import type { DataRecord, DataValue } from "@aaw/core/schema/types";

import type {
  RawLinguisticsDocumentInput,
  RawLinguisticsSentenceInput,
  RawLinguisticsSentenceSourceInput,
  RawMarkdownNodeInput,
  RawTokenInput,
} from "./fusion.js";
import {
  phraseKind,
  phraseLevel,
  roleFromDeprel,
  tokenKind,
  type LinguisticNodeKind,
  type PhraseNodeKind,
} from "./kinds.js";
import { isPreterminal, parsePtb, type PtbTree } from "./ptb.js";
import type { Span } from "./types.js";

export type AstStoreNodeId = string;
type MarkdownStoreNodeKind =
  | "Blockquote"
  | "CodeBlock"
  | "FootnoteDefinition"
  | "Heading"
  | "HtmlBlock"
  | "Link"
  | "LinkDefinition"
  | "List"
  | "ListItem"
  | "Paragraph"
  | "Phrase"
  | "Section"
  | "Table"
  | "TableCell"
  | "TableRow"
  | "ThematicBreak";

export type AstStoreNodeKind = "Document" | "Sentence" | LinguisticNodeKind | MarkdownStoreNodeKind;

export type AstStoreNode = {
  readonly id: AstStoreNodeId;
  readonly kind: AstStoreNodeKind;
  readonly parent: AstStoreNodeId | null;
  readonly children: readonly AstStoreNodeId[];
  readonly attrs: DataRecord;
  readonly raw: unknown;
};

export type AstStoreIndexes = {
  readonly byAttr: Readonly<Record<string, Readonly<Record<string, readonly AstStoreNodeId[]>>>>;
  readonly byKind: Readonly<Record<string, readonly AstStoreNodeId[]>>;
};

export type AstStore = {
  readonly indexes: AstStoreIndexes;
  readonly nodes: Readonly<Record<AstStoreNodeId, AstStoreNode>>;
  readonly root: AstStoreNodeId;
};

export type HydratedAstStoreNode = Omit<AstStoreNode, "children" | "parent"> & {
  readonly children: readonly HydratedAstStoreNode[];
  readonly parentNode: HydratedAstStoreNode | null;
  readonly refersTo: HydratedAstStoreNode | null;
  readonly ancestors: () => readonly HydratedAstStoreNode[];
  readonly closest: (
    predicate: (node: HydratedAstStoreNode) => boolean,
  ) => HydratedAstStoreNode | null;
};

export type HydratedAstStore = {
  readonly byAttr: (name: string, value: DataValue) => readonly HydratedAstStoreNode[];
  readonly node: (id: AstStoreNodeId) => HydratedAstStoreNode | null;
  readonly root: HydratedAstStoreNode;
  readonly select: (kind: AstStoreNodeKind) => readonly HydratedAstStoreNode[];
  readonly store: AstStore;
};

export type AstStoreMeasurement = {
  readonly byteSize: number;
  readonly nodeCount: number;
};

export type CorefMentionStoreInput = {
  readonly confidence?: number | undefined;
  readonly provenance?: string | undefined;
  readonly span: Span;
};

export type CorefClusterStoreInput = readonly CorefMentionStoreInput[];

type BuildState = {
  readonly nextPhraseIndex: number;
  readonly tokenIndex: number;
};

type NodeEntry = readonly [AstStoreNodeId, AstStoreNode];

type BuildResult = {
  readonly entries: readonly NodeEntry[];
  readonly nodeId: AstStoreNodeId;
  readonly span: Span | null;
  readonly state: BuildState;
};

type MarkdownBuildPlan = {
  readonly childIds: readonly AstStoreNodeId[];
  readonly entries: readonly NodeEntry[];
  readonly sentenceParents: ReadonlyMap<number, AstStoreNodeId>;
};

const documentId = "document";
const markdownKinds = new Set<AstStoreNodeKind>([
  "Blockquote",
  "CodeBlock",
  "FootnoteDefinition",
  "Heading",
  "HtmlBlock",
  "Link",
  "LinkDefinition",
  "List",
  "ListItem",
  "Paragraph",
  "Section",
  "Table",
  "TableCell",
  "TableRow",
  "ThematicBreak",
]);

export function fromRawLinguisticsStore(input: {
  readonly document: RawLinguisticsDocumentInput;
}): AstStore {
  const sources = input.document.raw.sentences.map((sentence, index) =>
    sentenceSource({
      document: input.document,
      index,
      sentence,
    }),
  );
  const markdown = markdownBuildPlan({
    nodes: input.document.markdown?.nodes ?? [],
    sources,
  });
  const sentenceBuilds = input.document.raw.sentences.map((sentence, index) =>
    sentenceStoreNode({
      index,
      parent: markdown.sentenceParents.get(index) ?? documentId,
      sentence,
      source: sources[index],
    }),
  );
  const sentenceIds = sentenceBuilds.map((build) => build.nodeId);
  const documentNode: AstStoreNode = {
    id: documentId,
    kind: "Document",
    parent: null,
    children: markdown.childIds.length === 0 ? sentenceIds : markdown.childIds,
    attrs: {
      level: "document",
      lineCount: input.document.source.lineCount,
      path: input.document.source.path,
    },
    raw: input.document.source,
  };
  const nodes = nodesFromEntries([
    ...markdown.entries,
    ...sentenceBuilds.flatMap((build) => build.entries),
    nodeEntry(documentNode),
  ]);

  return {
    root: documentId,
    nodes,
    indexes: buildIndexes(nodes),
  };
}

export function hydrateStore(store: AstStore): HydratedAstStore {
  const node = (id: AstStoreNodeId): HydratedAstStoreNode | null => {
    const stored = store.nodes[id];

    return stored === undefined
      ? null
      : {
          id: stored.id,
          kind: stored.kind,
          attrs: stored.attrs,
          raw: stored.raw,
          get children() {
            return stored.children.flatMap((childId) => nodeListItem(node(childId)));
          },
          get parentNode() {
            return stored.parent === null ? null : node(stored.parent);
          },
          get refersTo() {
            const target = stringAttr(stored.attrs, "refersTo");

            return target === null ? null : node(target);
          },
          ancestors: () => ancestors(node(stored.id)),
          closest: (predicate) => closest(node(stored.id), predicate),
        };
  };

  return {
    store,
    root: requireNode(node(store.root), store.root),
    node,
    select: (kind) => (store.indexes.byKind[kind] ?? []).flatMap((id) => nodeListItem(node(id))),
    byAttr: (name, value) =>
      (store.indexes.byAttr[name]?.[attrValueKey(value)] ?? []).flatMap((id) =>
        nodeListItem(node(id)),
      ),
  };
}

export function measureStore(store: AstStore): AstStoreMeasurement {
  return {
    nodeCount: Object.keys(store.nodes).length,
    byteSize: new TextEncoder().encode(JSON.stringify(store)).length,
  };
}

export function withCoreference(input: {
  readonly clusters: readonly CorefClusterStoreInput[];
  readonly provenance?: string | undefined;
  readonly store: AstStore;
}): AstStore {
  const nodes = nodesFromEntries([
    ...Object.values(input.store.nodes).map(nodeEntry),
    ...input.clusters.flatMap((cluster) =>
      withCoreferenceCluster({
        cluster,
        nodes: input.store.nodes,
        provenance: input.provenance,
      }),
    ),
  ]);

  return {
    ...input.store,
    nodes,
    indexes: buildIndexes(nodes),
  };
}

function markdownBuildPlan(input: {
  readonly nodes: readonly RawMarkdownNodeInput[];
  readonly sources: readonly RawLinguisticsSentenceSourceInput[];
}): MarkdownBuildPlan {
  if (input.nodes.length === 0) {
    return {
      childIds: [],
      entries: [],
      sentenceParents: new Map(),
    };
  }

  const markdownIds = new Map(input.nodes.map((node, index) => [node.id, markdownId(index)]));
  const sentenceIds = new Map(
    input.sources.map((source, index) => [source.markdownSemanticId, sentenceId(index)]),
  );
  const sentenceParents = markdownSentenceParents({
    markdownIds,
    nodes: input.nodes,
    sources: input.sources,
  });
  const childIds = [
    ...input.nodes.flatMap((node, index) => (node.parent === null ? [markdownId(index)] : [])),
    ...input.sources.flatMap((_, index) => (sentenceParents.has(index) ? [] : [sentenceId(index)])),
  ];
  const entries = input.nodes.map((node, index) =>
    nodeEntry({
      id: markdownId(index),
      kind: markdownStoreKind(node.kind),
      parent: node.parent === null ? documentId : (markdownIds.get(node.parent) ?? documentId),
      children: [
        ...(node.sentenceIndex === null ? [] : [sentenceId(node.sentenceIndex)]),
        ...node.children.flatMap((child) => markdownIds.get(child) ?? sentenceIds.get(child) ?? []),
      ],
      attrs: {
        ...withoutRole(node.attrs),
        level: "block",
        ...(node.span === null ? {} : { span: spanValue(node.span) }),
        text: node.text,
      },
      raw: node.raw,
    }),
  );

  return {
    childIds,
    entries,
    sentenceParents,
  };
}

function markdownSentenceParents(input: {
  readonly markdownIds: ReadonlyMap<string, AstStoreNodeId>;
  readonly nodes: readonly RawMarkdownNodeInput[];
  readonly sources: readonly RawLinguisticsSentenceSourceInput[];
}): ReadonlyMap<number, AstStoreNodeId> {
  return new Map(
    input.sources.flatMap((source, index) => {
      const owner = input.nodes.find((node) => node.sentenceIndex === index);
      const container = input.nodes.find((node) =>
        source.markdownSemanticId === undefined
          ? false
          : node.children.includes(source.markdownSemanticId),
      );
      const parentId =
        (owner === undefined ? undefined : input.markdownIds.get(owner.id)) ??
        (container === undefined ? undefined : input.markdownIds.get(container.id));

      return parentId === undefined ? [] : [[index, parentId] as const];
    }),
  );
}

function markdownStoreKind(kind: string): AstStoreNodeKind {
  if (markdownKinds.has(kind as AstStoreNodeKind)) {
    return kind as AstStoreNodeKind;
  }

  throw new Error(`Unsupported Markdown AST store kind "${kind}".`);
}

function withoutRole(attrs: DataRecord): DataRecord {
  return Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "role"));
}

function markdownId(index: number): AstStoreNodeId {
  return `m${String(index + 1)}`;
}

function sentenceStoreNode(input: {
  readonly index: number;
  readonly parent: AstStoreNodeId;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput | undefined;
}): BuildResult {
  const id = sentenceId(input.index);
  const source =
    input.source ?? fallbackSentenceSource({ index: input.index, sentence: input.sentence });
  const child = sentenceChild({
    sentenceId: id,
    sentence: input.sentence,
    source,
  });
  const node: AstStoreNode = {
    id,
    kind: "Sentence",
    parent: input.parent,
    children: [child.nodeId],
    attrs: sentenceAttrs({
      sentence: input.sentence,
      source,
    }),
    raw: input.sentence,
  };

  return {
    nodeId: id,
    span: source.span,
    entries: [...child.entries, nodeEntry(node)],
    state: child.state,
  };
}

function sentenceChild(input: {
  readonly sentenceId: AstStoreNodeId;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
}): BuildResult {
  const state = emptyBuildState();

  return input.sentence.constituency?.format === "ptb"
    ? buildPtbNode({
        parent: input.sentenceId,
        sentence: input.sentence,
        sentenceId: input.sentenceId,
        source: input.source,
        state,
        tree: parsePtb(input.sentence.constituency.parse),
      })
    : directTokenPhrase({
        parent: input.sentenceId,
        sentence: input.sentence,
        sentenceId: input.sentenceId,
        source: input.source,
        state,
      });
}

function buildPtbNode(input: {
  readonly parent: AstStoreNodeId;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly sentenceId: AstStoreNodeId;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly state: BuildState;
  readonly tree: PtbTree;
}): BuildResult {
  if (isPreterminal(input.tree)) {
    return tokenStoreNode({
      parent: input.parent,
      sentenceId: input.sentenceId,
      source: input.source,
      state: input.state,
      token: input.sentence.tokens[input.state.tokenIndex],
    });
  }

  const id = phraseId({
    index: input.state.nextPhraseIndex,
    sentenceId: input.sentenceId,
  });
  const childBuild = input.tree.children.reduce<{
    readonly children: readonly AstStoreNodeId[];
    readonly entries: readonly NodeEntry[];
    readonly spans: readonly Span[];
    readonly state: BuildState;
  }>(
    (current, child) => {
      if (typeof child === "string") {
        return current;
      }

      const built = buildPtbNode({
        parent: id,
        sentence: input.sentence,
        sentenceId: input.sentenceId,
        source: input.source,
        state: current.state,
        tree: child,
      });

      return {
        children: [...current.children, built.nodeId],
        entries: [...current.entries, ...built.entries],
        spans: [...current.spans, ...spanListItem(built.span)],
        state: built.state,
      };
    },
    {
      children: [],
      entries: [],
      spans: [],
      state: {
        ...input.state,
        nextPhraseIndex: input.state.nextPhraseIndex + 1,
      },
    },
  );
  const span = nodeSpan(childBuild.spans);
  const kind = phraseKind(input.tree.cat);
  const role = phraseRole({
    endTokenIndex: childBuild.state.tokenIndex,
    sentence: input.sentence,
    startTokenIndex: input.state.tokenIndex,
  });
  const node: AstStoreNode = {
    id,
    kind,
    parent: input.parent,
    children: childBuild.children,
    attrs: phraseAttrs({
      cat: input.tree.cat,
      kind,
      role,
      source: input.source,
      span,
    }),
    raw: input.tree,
  };

  return {
    nodeId: id,
    span,
    entries: [...childBuild.entries, nodeEntry(node)],
    state: childBuild.state,
  };
}

function directTokenPhrase(input: {
  readonly parent: AstStoreNodeId;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly sentenceId: AstStoreNodeId;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly state: BuildState;
}): BuildResult {
  const id = phraseId({
    index: input.state.nextPhraseIndex,
    sentenceId: input.sentenceId,
  });
  const tokenBuilds = input.sentence.tokens.map((token, offset) =>
    tokenStoreNode({
      parent: id,
      sentenceId: input.sentenceId,
      source: input.source,
      state: {
        ...input.state,
        nextPhraseIndex: input.state.nextPhraseIndex + 1,
        tokenIndex: input.state.tokenIndex + offset,
      },
      token,
    }),
  );
  const children = tokenBuilds.map((build) => build.nodeId);
  const spans = tokenBuilds.flatMap((build) => spanListItem(build.span));
  const span = nodeSpan(spans);
  const kind = phraseKind("FRAG");
  const role = phraseRole({
    endTokenIndex: input.state.tokenIndex + input.sentence.tokens.length,
    sentence: input.sentence,
    startTokenIndex: input.state.tokenIndex,
  });
  const node: AstStoreNode = {
    id,
    kind,
    parent: input.parent,
    children,
    attrs: phraseAttrs({
      cat: "FRAG",
      kind,
      role,
      source: input.source,
      span,
    }),
    raw: null,
  };

  return {
    nodeId: id,
    span,
    entries: [...tokenBuilds.flatMap((build) => build.entries), nodeEntry(node)],
    state: {
      ...input.state,
      nextPhraseIndex: input.state.nextPhraseIndex + 1,
      tokenIndex: input.state.tokenIndex + input.sentence.tokens.length,
    },
  };
}

function tokenStoreNode(input: {
  readonly parent: AstStoreNodeId;
  readonly sentenceId: AstStoreNodeId;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly state: BuildState;
  readonly token: RawTokenInput | undefined;
}): BuildResult {
  const id = tokenId({
    index: input.state.tokenIndex,
    sentenceId: input.sentenceId,
  });
  const span =
    input.token === undefined
      ? null
      : sourceSpan({
          source: input.source,
          span: input.token.span,
        });
  const node: AstStoreNode = {
    id,
    kind: input.token === undefined ? "Other" : tokenKind(input.token.pos),
    parent: input.parent,
    children: [],
    attrs:
      input.token === undefined
        ? { level: "token" }
        : tokenAttrs({
            sentenceId: input.sentenceId,
            source: input.source,
            token: input.token,
          }),
    raw: input.token ?? null,
  };

  return {
    nodeId: id,
    span,
    entries: [nodeEntry(node)],
    state: {
      ...input.state,
      tokenIndex: input.state.tokenIndex + 1,
    },
  };
}

function sentenceAttrs(input: {
  readonly sentence: RawLinguisticsSentenceInput;
  readonly source: RawLinguisticsSentenceSourceInput;
}): DataRecord {
  return {
    headingPath: input.source.headingPath,
    id: input.sentence.id,
    index: input.source.index,
    level: "statement",
    ...markdownSourceAttrs(input.source),
    markdownKind: input.source.markdownKind,
    ...(input.source.span === null ? {} : { span: spanValue(input.source.span) }),
    ...(input.source.sourceRanges === undefined
      ? {}
      : { sourceRanges: input.source.sourceRanges.map(spanValue) }),
    text: input.sentence.text,
  };
}

function markdownSourceAttrs(source: RawLinguisticsSentenceSourceInput): DataRecord {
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

function phraseAttrs(input: {
  readonly cat: string;
  readonly kind: PhraseNodeKind;
  readonly role: string | null;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span | null;
}): DataRecord {
  return {
    cat: input.cat,
    level: phraseLevel(input.kind),
    ...(input.role === null ? {} : { role: input.role }),
    ...(input.span === null
      ? {}
      : {
          span: spanValue(input.span),
          text: textForSpan({
            source: input.source,
            span: input.span,
          }),
        }),
  };
}

function phraseRole(input: {
  readonly endTokenIndex: number;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly startTokenIndex: number;
}): string | null {
  const head = phraseHeadToken(input);

  return head === undefined ? null : roleFromDeprel(head.deprel);
}

function phraseHeadToken(input: {
  readonly endTokenIndex: number;
  readonly sentence: RawLinguisticsSentenceInput;
  readonly startTokenIndex: number;
}): RawTokenInput | undefined {
  const tokens = input.sentence.tokens.slice(input.startTokenIndex, input.endTokenIndex);
  const candidates = tokens.filter(
    (token) =>
      token.pos !== "PUNCT" &&
      (token.head === null ||
        token.head < input.startTokenIndex ||
        token.head >= input.endTokenIndex),
  );

  return candidates[0];
}

function tokenAttrs(input: {
  readonly sentenceId: AstStoreNodeId;
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly token: RawTokenInput;
}): DataRecord {
  const span = sourceSpan({
    source: input.source,
    span: input.token.span,
  });

  return {
    deprel: normalizedDeprel(input.token.deprel),
    feats: dataRecord(input.token.morph),
    head: headId({
      sentenceId: input.sentenceId,
      token: input.token,
    }),
    index: input.token.index,
    lemma: input.token.lemma,
    level: "token",
    ...(input.token.ner === undefined
      ? {}
      : {
          entity: {
            type: input.token.ner,
          },
          ner: input.token.ner,
        }),
    span: spanValue(span),
    text: input.token.text,
    role: roleFromDeprel(input.token.deprel),
    ...inlineMarkAttrs({
      source: input.source,
      span,
    }),
    upos: input.token.pos,
    xpos: input.token.tag,
  };
}

function inlineMarkAttrs(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span;
}): DataRecord {
  const marks = dataArray(input.source.inlineMarks).filter((mark) =>
    overlaps(recordSpan(recordValue(mark)["span"]), input.span),
  );

  return marks.reduce<DataRecord>(
    (attrs, mark) => ({
      ...attrs,
      ...inlineMarkBooleans(recordValue(mark)),
    }),
    {},
  );
}

function inlineMarkBooleans(mark: DataRecord): DataRecord {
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

function buildIndexes(nodes: Readonly<Record<AstStoreNodeId, AstStoreNode>>): AstStoreIndexes {
  const nodeList = Object.values(nodes);

  return {
    byKind: nodeList.reduce<AstStoreIndexes["byKind"]>(
      (index, node) => appendIndexValue(index, node.kind, node.id),
      {},
    ),
    byAttr: nodeList.reduce<AstStoreIndexes["byAttr"]>(indexNodeAttrs, {}),
  };
}

function indexNodeAttrs(
  index: AstStoreIndexes["byAttr"],
  node: AstStoreNode,
): AstStoreIndexes["byAttr"] {
  return Object.entries(node.attrs).reduce<AstStoreIndexes["byAttr"]>(
    (current, [name, value]) => appendNestedIndexValue(current, name, attrValueKey(value), node.id),
    index,
  );
}

function appendIndexValue(
  index: Readonly<Record<string, readonly AstStoreNodeId[]>>,
  key: string,
  id: AstStoreNodeId,
): Readonly<Record<string, readonly AstStoreNodeId[]>> {
  // Local append only; the store exposes readonly index records.
  const ids = index[key] ?? [];

  Reflect.apply(Array.prototype.push, ids, [id]);
  Reflect.set(index, key, ids);

  return index;
}

function appendNestedIndexValue(
  index: AstStoreIndexes["byAttr"],
  name: string,
  key: string,
  id: AstStoreNodeId,
): AstStoreIndexes["byAttr"] {
  const attrIndex = index[name] ?? {};

  appendIndexValue(attrIndex, key, id);
  Reflect.set(index, name, attrIndex);

  return index;
}

function attrValueKey(value: DataValue): string {
  return typeof value === "string" ? value : JSON.stringify(stableDataValue(value));
}

function stableDataValue(value: DataValue): DataValue {
  if (isDataArray(value)) {
    return value.map(stableDataValue);
  }

  if (isDataRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stableDataValue(item)]),
    );
  }

  return value;
}

function isDataRecord(value: unknown): value is DataRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDataArray(value: DataValue): value is readonly DataValue[] {
  return Array.isArray(value);
}

function dataArray(value: DataValue | undefined): readonly DataValue[] {
  return isDataArrayOrUndefined(value) ? value : [];
}

function recordValue(value: DataValue): DataRecord {
  return isDataRecord(value) ? value : {};
}

function dataRecord(input: Readonly<Record<string, string>>): DataRecord {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value]));
}

function isDataArrayOrUndefined(value: DataValue | undefined): value is readonly DataValue[] {
  return Array.isArray(value);
}

function withCoreferenceCluster(input: {
  readonly cluster: CorefClusterStoreInput;
  readonly nodes: Readonly<Record<AstStoreNodeId, AstStoreNode>>;
  readonly provenance?: string | undefined;
}): readonly NodeEntry[] {
  const mentions = input.cluster.flatMap((mention) =>
    alignedMention({
      mention,
      nodes: input.nodes,
    }),
  );
  const [target] = mentions;

  return target === undefined
    ? []
    : mentions.slice(1).flatMap((mention) =>
        mention.node.id === target.node.id
          ? []
          : [
              nodeEntry({
                ...mention.node,
                attrs: {
                  ...mention.node.attrs,
                  coref: {
                    confidence: mention.mention.confidence ?? 1,
                    provenance: mention.mention.provenance ?? input.provenance ?? "coref",
                  },
                  refersTo: target.node.id,
                },
              }),
            ],
      );
}

function alignedMention(input: {
  readonly mention: CorefMentionStoreInput;
  readonly nodes: Readonly<Record<AstStoreNodeId, AstStoreNode>>;
}): readonly {
  readonly mention: CorefMentionStoreInput;
  readonly node: AstStoreNode;
}[] {
  const [node] = Object.values(input.nodes)
    .filter((candidate) => sameSpan(recordSpan(candidate.attrs["span"]), input.mention.span))
    .sort((left, right) => corefNodeRank(left) - corefNodeRank(right));

  return node === undefined
    ? []
    : [
        {
          mention: input.mention,
          node,
        },
      ];
}

function corefNodeRank(node: AstStoreNode): number {
  return node.attrs["level"] === "phrase" || node.attrs["level"] === "clause"
    ? 0
    : node.attrs["level"] === "token"
      ? 1
      : node.kind === "Sentence"
        ? 2
        : 3;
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

function sameSpan(left: Span | null, right: Span): boolean {
  return left !== null && left.start === right.start && left.end === right.end;
}

function overlaps(left: Span | null, right: Span): boolean {
  return left !== null && left.start < right.end && right.start < left.end;
}

function nodeEntry(node: AstStoreNode): NodeEntry {
  return [node.id, node];
}

function nodesFromEntries(
  entries: readonly NodeEntry[],
): Readonly<Record<AstStoreNodeId, AstStoreNode>> {
  return Object.fromEntries(entries);
}

function emptyBuildState(): BuildState {
  return {
    nextPhraseIndex: 1,
    tokenIndex: 0,
  };
}

function ancestors(node: HydratedAstStoreNode | null): readonly HydratedAstStoreNode[] {
  return node?.parentNode === undefined || node.parentNode === null
    ? []
    : [node.parentNode, ...ancestors(node.parentNode)];
}

function closest(
  node: HydratedAstStoreNode | null,
  predicate: (node: HydratedAstStoreNode) => boolean,
): HydratedAstStoreNode | null {
  return node === null ? null : predicate(node) ? node : closest(node.parentNode, predicate);
}

function nodeListItem(node: HydratedAstStoreNode | null): readonly HydratedAstStoreNode[] {
  return node === null ? [] : [node];
}

function requireNode(node: HydratedAstStoreNode | null, id: AstStoreNodeId): HydratedAstStoreNode {
  if (node === null) {
    throw new Error(`AST store is missing required node ${id}.`);
  }

  return node;
}

function stringAttr(attrs: DataRecord, key: string): string | null {
  const value = attrs[key];

  return typeof value === "string" ? value : null;
}

function spanValue(span: Span): DataRecord {
  return {
    end: span.end,
    start: span.start,
  };
}

function spanListItem(span: Span | null): readonly Span[] {
  return span === null ? [] : [span];
}

function nodeSpan(spans: readonly Span[]): Span | null {
  return spans.length === 0
    ? null
    : {
        start: Math.min(...spans.map((span) => span.start)),
        end: Math.max(...spans.map((span) => span.end)),
      };
}

function sentenceSource(input: {
  readonly document: RawLinguisticsDocumentInput;
  readonly index: number;
  readonly sentence: RawLinguisticsSentenceInput;
}): RawLinguisticsSentenceSourceInput {
  return (
    input.document.sentenceSourceMap.find((source) => source.id === input.sentence.id) ??
    input.document.sentenceSourceMap[input.index] ??
    fallbackSentenceSource({ index: input.index, sentence: input.sentence })
  );
}

function fallbackSentenceSource(input: {
  readonly index: number;
  readonly sentence: RawLinguisticsSentenceInput;
}): RawLinguisticsSentenceSourceInput {
  return {
    headingPath: [],
    id: input.sentence.id,
    index: input.index,
    markdownKind: "statement",
    span: {
      start: 0,
      end: input.sentence.text.length,
    },
    text: input.sentence.text,
  };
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

function textForSpan(input: {
  readonly source: RawLinguisticsSentenceSourceInput;
  readonly span: Span;
}): string {
  if (input.source.span === null) {
    return "";
  }

  const relativeStart = Math.max(0, input.span.start - input.source.span.start);
  const relativeEnd = Math.max(relativeStart, input.span.end - input.source.span.start);

  return input.source.text.slice(relativeStart, relativeEnd);
}

function headId(input: {
  readonly sentenceId: AstStoreNodeId;
  readonly token: RawTokenInput;
}): AstStoreNodeId | null {
  return input.token.head === null
    ? null
    : tokenId({
        index: input.token.head,
        sentenceId: input.sentenceId,
      });
}

function normalizedDeprel(value: string): string {
  return value === "ROOT" ? "root" : value;
}

function sentenceId(index: number): AstStoreNodeId {
  return `s${String(index + 1)}`;
}

function phraseId(input: {
  readonly index: number;
  readonly sentenceId: AstStoreNodeId;
}): AstStoreNodeId {
  return `${input.sentenceId}:p${String(input.index)}`;
}

function tokenId(input: {
  readonly index: number;
  readonly sentenceId: AstStoreNodeId;
}): AstStoreNodeId {
  return `${input.sentenceId}:t${String(input.index + 1)}`;
}
