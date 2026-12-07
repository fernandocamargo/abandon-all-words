import type { DataValue } from "@aaw/core/schema/types";

import { phraseKind, phraseLevel, roleFromDeprel, tokenKind } from "./kinds.js";
import { parsePtb, isPreterminal, type PtbTree } from "./ptb.js";
import {
  schemaVersion,
  type Attrs,
  type Diagnostic,
  type Document,
  type Edge,
  type EdgeRel,
  type Node,
  type Span,
} from "./types.js";

export type RawLinguisticsDocumentInput = {
  readonly markdown?: RawMarkdownStructureInput | undefined;
  readonly raw: {
    readonly sentences: readonly RawLinguisticsSentenceInput[];
  };
  readonly sentenceSourceMap: readonly RawLinguisticsSentenceSourceInput[];
  readonly source: {
    readonly lineCount: number;
    readonly path: string;
  };
};

export type RawMarkdownStructureInput = {
  readonly nodes: readonly RawMarkdownNodeInput[];
};

export type RawMarkdownNodeInput = {
  readonly attrs: Record<string, DataValue>;
  readonly children: readonly string[];
  readonly id: string;
  readonly kind: string;
  readonly parent: string | null;
  readonly raw: Record<string, DataValue>;
  readonly sentenceIndex: number | null;
  readonly span: Span | null;
  readonly text: string;
};

export type RawLinguisticsSentenceInput = {
  readonly constituency: {
    readonly format: "ptb";
    readonly parse: string;
  } | null;
  readonly diagnostics: readonly RawDiagnosticInput[];
  readonly id: string;
  readonly text: string;
  readonly tokens: readonly RawTokenInput[];
};

export type RawTokenInput = {
  readonly deprel: string;
  readonly diagnostics?: readonly RawDiagnosticInput[] | undefined;
  readonly head: number | null;
  readonly index: number;
  readonly lemma: string;
  readonly morph: Record<string, string>;
  readonly ner?: string | undefined;
  readonly pos: string;
  readonly span: Span;
  readonly tag: string;
  readonly text: string;
};

export type RawDiagnosticInput = {
  readonly code: string;
  readonly message: string;
  readonly severity: "info" | "warn" | "error";
  readonly span?: Span | undefined;
};

export type RawLinguisticsSentenceSourceInput = {
  readonly headingPath: readonly string[];
  readonly id: string;
  readonly index: number;
  readonly inlineMarks?: DataValue | undefined;
  readonly links?: DataValue | undefined;
  readonly listItem?: DataValue | undefined;
  readonly markdownKind: string;
  readonly markdownSemanticId?: string | undefined;
  readonly sourceRanges?: readonly Span[] | undefined;
  readonly span: Span | null;
  readonly table?: DataValue | undefined;
  readonly text: string;
};

type TokenBuild = {
  readonly index: number;
  readonly node: Node;
};

type BuildState = {
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly tokenIndex: number;
};

type BuildResult = {
  readonly node: Node;
  readonly state: BuildState;
};

type PhraseFunctionInput = {
  readonly cat: string;
  readonly endTokenIndex: number;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly startTokenIndex: number;
};

const fullConfidence = 1;
const confidenceFloor = 0.125;
const confidencePenaltyBySeverity = {
  error: 0.5,
  info: 0.125,
  warn: 0.25,
} as const satisfies Readonly<Record<Diagnostic["severity"], number>>;

export function fromRawLinguisticsDocument(input: {
  readonly document: RawLinguisticsDocumentInput;
}): Document {
  const sentences = input.document.raw.sentences.map((sentence, index) =>
    sentenceNode({
      sentence,
      source: sentenceSource({
        document: input.document,
        index,
        sentence,
      }),
    }),
  );

  return {
    schemaVersion,
    source: input.document.source,
    root: {
      kind: "Document",
      text: sentences.map((sentence) => sentence.text).join("\n"),
      span: documentSpan(sentences),
      attrs: {
        level: "document",
      },
      edges: sentences.map((node) => edge("sentence", node)),
      diagnostics: [],
      confidence: fullConfidence,
      provenance: "grammar",
    },
  };
}

function sentenceNode(input: {
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
}): Node {
  const childWithoutDependencyEdges =
    input.sentence.constituency?.format === "ptb"
      ? phraseFromPtb({
          source: input.source,
          state: {
            sentence: input.sentence,
            source: input.source,
            tokenIndex: 0,
          },
          tree: parsePtb(input.sentence.constituency.parse),
        }).node
      : directTokenPhrase({
          sentence: input.sentence,
          source: input.source,
        });
  const child = withDependencyEdges({
    node: childWithoutDependencyEdges,
    sentence: input.sentence,
  });

  const diagnostics = input.sentence.diagnostics.map((item) =>
    diagnostic({
      code: item.code,
      message: item.message,
      severity: item.severity,
      span: input.source.span ?? undefined,
    }),
  );

  return {
    id: input.source.id,
    kind: "Sentence",
    text: input.sentence.text,
    span: input.source.span,
    ...(input.source.sourceRanges === undefined ? {} : { sourceRanges: input.source.sourceRanges }),
    attrs: {
      cat: child.attrs["cat"] ?? null,
      headingPath: input.source.headingPath,
      index: input.source.index,
      level: "statement",
      ...markdownSourceAttrs(input.source),
      markdownKind: input.source.markdownKind,
    },
    edges: [edge("child", child)],
    diagnostics,
    confidence: confidenceFor(diagnostics),
    provenance: "grammar",
  };
}

function markdownSourceAttrs(source: RawLinguisticsSentenceSourceInput): Attrs {
  return {
    ...(source.inlineMarks === undefined ? {} : { inlineMarks: source.inlineMarks }),
    ...(source.links === undefined ? {} : { links: source.links }),
    ...(source.listItem === undefined ? {} : { listItem: source.listItem }),
    ...(source.markdownSemanticId === undefined
      ? {}
      : { markdownSemanticId: source.markdownSemanticId }),
    ...(source.table === undefined ? {} : { table: source.table }),
  };
}

function phraseFromPtb(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly state: BuildState;
  readonly tree: PtbTree;
}): BuildResult {
  if (isPreterminal(input.tree)) {
    return tokenBuild({
      preterminal: input.tree.cat,
      state: input.state,
    });
  }

  const childResult = input.tree.children.reduce<{
    readonly nodes: readonly Node[];
    readonly state: BuildState;
  }>(
    (current, child) => {
      if (typeof child === "string") {
        return current;
      }

      const result = phraseFromPtb({
        source: input.source,
        state: current.state,
        tree: child,
      });

      return {
        nodes: [...current.nodes, result.node],
        state: result.state,
      };
    },
    {
      nodes: [],
      state: input.state,
    },
  );
  const span = nodeSpan(childResult.nodes);
  const functionInput = {
    cat: input.tree.cat,
    endTokenIndex: childResult.state.tokenIndex,
    sentence: input.state.sentence,
    startTokenIndex: input.state.tokenIndex,
  };
  const kind = phraseKind(input.tree.cat);
  const func = phraseFunction(functionInput);
  const role = phraseRole(functionInput);
  const diagnostics = promotedImperativeContradictingNounPhrase({
    endTokenIndex: childResult.state.tokenIndex,
    sentence: input.state.sentence,
    source: input.source,
    span,
    startTokenIndex: input.state.tokenIndex,
    tree: input.tree,
  })
    ? [
        diagnostic({
          code: "constituency-promoted-imperative-np",
          message:
            "A promoted imperative leading token still has a full-sentence NP constituency label; phrase confidence is lowered until the constituency projection is reconciled.",
          span: span ?? undefined,
        }),
      ]
    : [];

  return {
    node: {
      kind,
      text: textForSpan({
        source: input.source,
        span,
      }),
      span,
      attrs: {
        cat: input.tree.cat,
        level: phraseLevel(kind),
        ...(func === null ? {} : { func }),
        ...(role === null ? {} : { role }),
      },
      edges: childResult.nodes.map((node) => edge("child", node)),
      diagnostics,
      confidence: confidenceFor(diagnostics),
      provenance: "grammar",
    },
    state: childResult.state,
  };
}

function directTokenPhrase(input: {
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
}): Node {
  const nodes = input.sentence.tokens.map(
    (token, tokenIndex) =>
      tokenNode({
        source: input.source,
        token,
        tokenIndex,
      }).node,
  );
  const span = nodeSpan(nodes);
  const kind = phraseKind("FRAG");
  const role = phraseRole({
    cat: "FRAG",
    endTokenIndex: input.sentence.tokens.length,
    sentence: input.sentence,
    startTokenIndex: 0,
  });
  const diagnostics = [
    diagnostic({
      code: "constituency-missing",
      message: "No constituency parse was available for this sentence.",
      span: input.source.span ?? undefined,
    }),
  ];

  return {
    kind,
    text: textForSpan({ source: input.source, span }),
    span,
    attrs: {
      cat: "FRAG",
      level: phraseLevel(kind),
      ...(role === null ? {} : { role }),
    },
    edges: nodes.map((node) => edge("child", node)),
    diagnostics,
    confidence: confidenceFor(diagnostics),
    provenance: "grammar",
  };
}

function tokenBuild(input: {
  readonly preterminal?: string | undefined;
  readonly state: BuildState;
}): BuildResult {
  const result = tokenNode({
    preterminal: input.preterminal,
    source: input.state.source,
    token: input.state.sentence.tokens[input.state.tokenIndex],
    tokenIndex: input.state.tokenIndex,
  });

  return {
    node: result.node,
    state: {
      ...input.state,
      tokenIndex: input.state.tokenIndex + 1,
    },
  };
}

function tokenNode(input: {
  readonly preterminal?: string | undefined;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly token: RawTokenInput | undefined;
  readonly tokenIndex: number;
}): TokenBuild {
  if (input.token === undefined) {
    return {
      index: input.tokenIndex,
      node: missingTokenNode(input),
    };
  }

  const head = headId(input.token);
  const span = sourceSpan({
    source: input.source,
    span: input.token.span,
  });
  const tokenDiagnostics = [
    ...(input.token.diagnostics ?? []).map((item) =>
      diagnostic({
        code: item.code,
        message: item.message,
        severity: item.severity,
        span: item.span ?? span,
      }),
    ),
    ...preterminalDiagnostics({
      preterminal: input.preterminal,
      span,
      token: input.token,
    }),
  ];

  return {
    index: input.tokenIndex,
    node: {
      id: tokenId(input.tokenIndex),
      kind: tokenKind(input.token.pos),
      text: input.token.text,
      span,
      attrs: {
        deprel: normalizedDeprel(input.token.deprel),
        head,
        lemma: input.token.lemma,
        level: "token",
        morph: input.token.morph,
        ...(input.token.ner === undefined
          ? {}
          : {
              entity: {
                type: input.token.ner,
              },
              ner: input.token.ner,
            }),
        pos: input.token.pos,
        ...inlineMarkAttrs({
          source: input.source,
          span,
        }),
        role: roleFromDeprel(input.token.deprel),
        tag: input.token.tag,
      },
      edges: [],
      diagnostics: tokenDiagnostics,
      confidence: confidenceFor(tokenDiagnostics),
      provenance: "grammar",
    },
  };
}

function preterminalDiagnostics(input: {
  readonly preterminal?: string | undefined;
  readonly span: Span;
  readonly token: RawTokenInput;
}): readonly Diagnostic[] {
  const preterminal = normalizedObservableTag(input.preterminal);
  const tag = normalizedObservableTag(input.token.tag);

  if (preterminal === null || tag === null || preterminal === tag) {
    return [];
  }

  return [
    diagnostic({
      code: "cross-layer.tag-disagreement",
      message: `Constituency preterminal ${preterminal} disagrees with token tag ${tag}.`,
      span: input.span,
    }),
  ];
}

function normalizedObservableTag(value: string | undefined): string | null {
  const tag = value?.trim();

  if (tag === undefined || tag.length === 0 || tag === "_" || tag === "TOK" || tag === "XX") {
    return null;
  }

  return tag;
}

function missingTokenNode(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly tokenIndex: number;
}): Node {
  const diagnostics = [
    diagnostic({
      code: "token-missing",
      message: `The constituency parse contains more leaves than raw tokens at index ${String(input.tokenIndex)}.`,
      span: input.source.span ?? undefined,
    }),
  ];

  return {
    id: tokenId(input.tokenIndex),
    kind: "Other",
    text: "",
    span: input.source.span,
    attrs: {
      level: "token",
    },
    edges: [],
    diagnostics,
    confidence: confidenceFor(diagnostics),
    provenance: "grammar",
  };
}

function phraseFunction(input: PhraseFunctionInput): string | null {
  const head = phraseHeadToken(input);
  const attachmentTokens = phraseAttachmentTokens(input);

  if (head === undefined) {
    return null;
  }

  const deprel = normalizedDeprel(head.deprel);

  if (subjectPhrase(attachmentTokens)) {
    return "SBJ";
  }

  if (purposeClause({ ...input, attachmentTokens })) {
    return "PRP";
  }

  if (deprel === "advcl" && ["S", "SBAR"].includes(baseCategory(input.cat))) {
    return "ADV";
  }

  if (temporalPhrase({ ...input, head })) {
    return "TMP";
  }

  if (predicateCategory(input.cat)) {
    if (deprel === "xcomp" || copDependent(input.sentence.tokens, head.index)) {
      return "PRD";
    }
  }

  if (directionalPhrase({ ...input, head })) {
    return "DIR";
  }

  if (locativePhrase(input)) {
    return "LOC";
  }

  return null;
}

function phraseRole(input: PhraseFunctionInput): string | null {
  const head = phraseHeadToken(input);

  return head === undefined ? null : roleFromDeprel(head.deprel);
}

function temporalPhrase(input: PhraseFunctionInput & { readonly head: RawTokenInput }): boolean {
  const deprel = normalizedDeprel(input.head.deprel);
  const cat = baseCategory(input.cat);

  if (["obl:tmod", "nmod:tmod"].includes(deprel)) {
    return cat === "PP" || cat === "NP" || cat === "ADVP";
  }

  return (cat === "ADVP" || cat === "NP" || cat === "PP") && entityType(input, ["DATE", "TIME"]);
}

function directionalPhrase(input: PhraseFunctionInput & { readonly head: RawTokenInput }): boolean {
  return (
    ["PP", "ADVP"].includes(baseCategory(input.cat)) &&
    ["nmod:dir", "obl:dir"].includes(normalizedDeprel(input.head.deprel))
  );
}

function locativePhrase(input: PhraseFunctionInput): boolean {
  return ["NP", "PP"].includes(baseCategory(input.cat)) && entityType(input, ["FAC", "GPE", "LOC"]);
}

function purposeClause(
  input: PhraseFunctionInput & { readonly attachmentTokens: readonly RawTokenInput[] },
): boolean {
  return (
    ["S", "SBAR"].includes(baseCategory(input.cat)) &&
    input.attachmentTokens.some(
      (token) => baseDeprel(normalizedDeprel(token.deprel)) === "advcl",
    ) &&
    input.sentence.tokens
      .slice(input.startTokenIndex, input.endTokenIndex)
      .some((token) => normalizedDeprel(token.deprel) === "mark" && token.tag === "TO")
  );
}

function subjectPhrase(tokens: readonly RawTokenInput[]): boolean {
  return tokens.some((token) =>
    ["nsubj", "csubj"].includes(baseDeprel(normalizedDeprel(token.deprel))),
  );
}

function phraseHeadToken(input: PhraseFunctionInput): RawTokenInput | undefined {
  return phraseAttachmentTokens(input)[0];
}

function phraseAttachmentTokens(input: PhraseFunctionInput): readonly RawTokenInput[] {
  const tokens = input.sentence.tokens.slice(input.startTokenIndex, input.endTokenIndex);
  return tokens.filter(
    (token) =>
      token.pos !== "PUNCT" &&
      (token.head === null ||
        token.head < input.startTokenIndex ||
        token.head >= input.endTokenIndex),
  );
}

function predicateCategory(cat: string): boolean {
  return ["ADJP", "NP", "PP"].includes(baseCategory(cat));
}

function copDependent(tokens: readonly RawTokenInput[], headIndex: number): boolean {
  return tokens.some(
    (token) => token.head === headIndex && normalizedDeprel(token.deprel) === "cop",
  );
}

function entityType(input: PhraseFunctionInput, types: readonly string[]): boolean {
  return input.sentence.tokens
    .slice(input.startTokenIndex, input.endTokenIndex)
    .some((token) => token.ner !== undefined && types.includes(token.ner));
}

function baseDeprel(value: string): string {
  return value.split(":")[0] ?? value;
}

function headId(token: RawTokenInput): string | null {
  if (token.head === null) {
    return null;
  }

  return tokenId(token.head);
}

function withDependencyEdges(input: {
  readonly node: Node;
  readonly sentence: RawLinguisticsSentenceInput;
}): Node {
  return attachDependencyEdges({
    node: input.node,
    sentence: input.sentence,
    tokenNodes: tokenNodesById(input.node),
  });
}

function attachDependencyEdges(input: {
  readonly node: Node;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly tokenNodes: Readonly<Record<string, Node>>;
}): Node {
  return {
    ...input.node,
    edges: [
      ...input.node.edges.map((item) => ({
        ...item,
        node:
          item.rel === "child" || item.rel === "sentence"
            ? attachDependencyEdges({
                node: item.node,
                sentence: input.sentence,
                tokenNodes: input.tokenNodes,
              })
            : item.node,
      })),
      ...dependencyEdgesForToken(input),
    ],
  };
}

function tokenNodesById(node: Node): Readonly<Record<string, Node>> {
  return {
    ...(node.attrs["level"] === "token" && node.id !== undefined ? { [node.id]: node } : {}),
    ...node.edges.reduce(
      (items, item) => ({
        ...items,
        ...(item.rel === "child" || item.rel === "sentence" ? tokenNodesById(item.node) : {}),
      }),
      {},
    ),
  };
}

function dependencyEdgesForToken(input: {
  readonly node: Node;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly tokenNodes: Readonly<Record<string, Node>>;
}): readonly Edge[] {
  const tokenIndex = tokenIndexFromId(input.node.id);
  const token = tokenIndex === null ? undefined : input.sentence.tokens[tokenIndex];

  if (token?.head === undefined || token.head === null) {
    return [];
  }

  const target = input.tokenNodes[tokenId(token.head)];

  return target === undefined || target.id === input.node.id
    ? []
    : [
        {
          node: target,
          rel: roleFromDeprel(token.deprel),
        },
      ];
}

function tokenIndexFromId(id: string | undefined): number | null {
  const match = id?.match(/^t(?<index>\d+)$/u);
  const index = match?.groups?.["index"] === undefined ? Number.NaN : Number(match.groups["index"]);

  return Number.isInteger(index) && index > 0 ? index - 1 : null;
}

function baseCategory(value: string): string {
  return value.split("-")[0] ?? value;
}

function tokenId(index: number): string {
  return `t${String(index + 1)}`;
}

function sourceSpan(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span;
}): Span {
  const { sourceRanges } = input.source;

  if (sourceRanges === undefined) {
    return input.source.span === null
      ? input.span
      : {
          start: input.source.span.start + input.span.start,
          end: input.source.span.start + input.span.end,
        };
  }

  const start = sourceRanges[input.span.start];
  const end = sourceRanges[input.span.end - 1];

  return start === undefined || end === undefined
    ? (input.source.span ?? input.span)
    : {
        start: start.start,
        end: end.end,
      };
}

function inlineMarkAttrs(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span;
}): Attrs {
  const marks = dataArray(input.source.inlineMarks).filter((mark) =>
    overlaps(recordSpan(recordValue(mark)["span"]), input.span),
  );

  return marks.reduce<Attrs>(
    (attrs, mark) => ({
      ...attrs,
      ...inlineMarkBooleans(recordValue(mark)),
    }),
    {},
  );
}

function inlineMarkBooleans(mark: Record<string, DataValue>): Attrs {
  return {
    ...(mark["code"] === true ? { code: true } : {}),
    ...(mark["emphasis"] === true ? { emphasis: true } : {}),
    ...(mark["footnoteReference"] === true ? { footnoteReference: true } : {}),
    ...(mark["image"] === true ? { image: true } : {}),
    ...(mark["imageReference"] === true ? { imageReference: true } : {}),
    ...(mark["lineBreak"] === true ? { lineBreak: true } : {}),
    ...(mark["linkReference"] === true ? { linkReference: true } : {}),
    ...(mark["strong"] === true ? { strong: true } : {}),
    ...(mark["strikethrough"] === true ? { strikethrough: true } : {}),
  };
}

function dataArray(value: DataValue | undefined): readonly DataValue[] {
  return isDataArray(value) ? value : [];
}

function recordValue(value: DataValue): Record<string, DataValue> {
  return isDataRecord(value) ? value : {};
}

function recordSpan(value: DataValue | undefined): Span | null {
  return isDataRecord(value) &&
    typeof value["start"] === "number" &&
    typeof value["end"] === "number"
    ? {
        end: value["end"],
        start: value["start"],
      }
    : null;
}

function isDataArray(value: DataValue | undefined): value is readonly DataValue[] {
  return Array.isArray(value);
}

function isDataRecord(value: DataValue | undefined): value is Record<string, DataValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function overlaps(left: Span | null, right: Span): boolean {
  return left !== null && left.start < right.end && right.start < left.end;
}

function nodeSpan(nodes: readonly Node[]): Span | null {
  const spans = nodes.flatMap((node) => (node.span === null ? [] : [node.span]));

  return spans.length === 0
    ? null
    : {
        start: Math.min(...spans.map((span) => span.start)),
        end: Math.max(...spans.map((span) => span.end)),
      };
}

function documentSpan(nodes: readonly Node[]): Span | null {
  return nodeSpan(nodes);
}

function sentenceSource(input: {
  readonly document: RawLinguisticsDocumentInput;
  readonly index: number;
  readonly sentence: RawLinguisticsSentenceInput;
}): RawLinguisticsSentenceSourceInput {
  return (
    input.document.sentenceSourceMap.find((source) => source.id === input.sentence.id) ??
    input.document.sentenceSourceMap[input.index] ?? {
      headingPath: [],
      id: input.sentence.id,
      index: input.index,
      markdownKind: "statement",
      span: {
        start: 0,
        end: input.sentence.text.length,
      },
      text: input.sentence.text,
    }
  );
}

function textForSpan(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span | null;
}): string {
  if (input.span === null || input.source.span === null) {
    return "";
  }

  const relativeStart = Math.max(0, input.span.start - input.source.span.start);
  const relativeEnd = Math.max(relativeStart, input.span.end - input.source.span.start);

  return input.source.text.slice(relativeStart, relativeEnd);
}

function confidenceFor(diagnostics: readonly Diagnostic[]): number {
  const score = diagnostics.reduce(
    (current, item) => current - confidencePenaltyBySeverity[item.severity],
    fullConfidence,
  );

  return Math.max(confidenceFloor, score);
}

function promotedImperativeContradictingNounPhrase(input: {
  readonly endTokenIndex: number;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span | null;
  readonly startTokenIndex: number;
  readonly tree: PtbTree;
}): boolean {
  return (
    input.startTokenIndex === 0 &&
    input.endTokenIndex === input.sentence.tokens.length &&
    baseCategory(input.tree.cat) === "NP" &&
    promotedLeadingToken(input.sentence) &&
    sameSpan(input.span, input.source.span)
  );
}

function promotedLeadingToken(sentence: RawLinguisticsSentenceInput): boolean {
  const [leading] = sentence.tokens;

  return (
    sentence.diagnostics.some(leadingOverridePromotedDiagnostic) ||
    (leading?.diagnostics ?? []).some(leadingOverridePromotedDiagnostic)
  );
}

function leadingOverridePromotedDiagnostic(input: RawDiagnosticInput): boolean {
  return input.code === "linguistics.leading_pos_override.promoted";
}

function sameSpan(left: Span | null, right: Span | null): boolean {
  return left !== null && right !== null && left.start === right.start && left.end === right.end;
}

function diagnostic(input: {
  readonly code: string;
  readonly message: string;
  readonly severity?: "info" | "warn" | "error" | undefined;
  readonly span?: Span | undefined;
}): Diagnostic {
  return {
    code: input.code,
    message: input.message,
    severity: input.severity ?? "warn",
    ...(input.span === undefined ? {} : { span: input.span }),
  };
}

function edge(rel: EdgeRel, node: Node): Edge {
  return { rel, node };
}

function normalizedDeprel(value: string): string {
  return value === "ROOT" ? "root" : value;
}
