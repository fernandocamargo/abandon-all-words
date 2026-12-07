import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import test from "node:test";

import type { DataValue } from "@aaw/core/schema/types";
import { v1 } from "@aaw/prose-ast";
import type {
  AstStore,
  AstStoreNode,
  AstStoreNodeId,
  Document,
  HydratedAstStoreNode,
  Node,
  RawLinguisticsDocumentInput,
  RawLinguisticsSentenceSourceInput,
  RawTokenInput,
} from "@aaw/prose-ast/v1/index";

void test("keeps the committed Document and Store golden snapshot stable", async () => {
  const expected = JSON.parse(
    await readFile("packages/prose-ast/test/fixtures/v1/document-store-golden.json", "utf8"),
  ) as {
    readonly document: Document;
    readonly store: AstStore;
  };
  const document = goldenRawDocument();

  assert.deepEqual(v1.fromRawLinguisticsDocument({ document }), expected.document);
  assert.deepEqual(v1.fromRawLinguisticsStore({ document }), expected.store);
});

void test("normalizes real Stanza+benepar output into a node store", async () => {
  const document = await readRawFixture("tables.stanza-benepar.linguistics.raw.json");
  const store = v1.fromRawLinguisticsStore({ document });
  const tokenIds = idsAtLevel(store, "token");
  const phraseIds = [...idsAtLevel(store, "phrase"), ...idsAtLevel(store, "clause")];
  const it = requireStoreNode(store, "s2:t1");
  const appears = requireStoreNode(store, "s2:t2");
  const rawAppears = requireValue(document.raw.sentences[1]?.tokens[1], "raw appears token");

  assert.equal(store.root, "document");
  assert.equal(store.nodes["document"]?.attrs["level"], "document");
  assert.equal(Object.keys(store.nodes).length, 13);
  assert.equal(unique(Object.keys(store.nodes)).length, Object.keys(store.nodes).length);
  assert.equal(tokenIds.length, 6);
  assert.equal(phraseIds.length, 4);
  assert.deepEqual(store.indexes.byKind["Verb"], ["s2:t2"]);
  assert.deepEqual(store.indexes.byKind["NounPhrase"], ["s1:p1", "s2:p2"]);
  assert.equal(it.kind, "Pronoun");
  assert.equal(it.attrs["level"], "token");
  assert.equal(it.attrs["role"], "Subject");
  assert.equal(it.attrs["head"], "s2:t2");
  assert.equal(appears.kind, "Verb");
  assert.equal(appears.attrs["level"], "token");
  assert.equal(appears.attrs["role"], "Root");
  assert.equal(appears.attrs["head"], null);
  assert.equal(appears.attrs["upos"], "VERB");
  assert.equal(appears.attrs["xpos"], "VBZ");
  assert.deepEqual(appears.raw, rawAppears);
  assert.equal(
    childLinks(store).every(({ child, parent }) => store.nodes[child]?.parent === parent),
    true,
  );
  assert.equal(
    Object.values(store.nodes).every((node) =>
      node.children.every((child) => typeof child === "string"),
    ),
    true,
  );
});

void test("hydrates store ids into DOM-style live node traversal", async () => {
  const document = await readRawFixture("tables.stanza-benepar.linguistics.raw.json");
  const store = v1.fromRawLinguisticsStore({ document });
  const view = v1.hydrateStore(store);
  const [appears] = view.byAttr("lemma", "appear");
  const sentence = appears?.closest((node) => node.kind === "Sentence") ?? null;
  const phrase = appears?.parentNode ?? null;

  assert.equal(view.root.kind, "Document");
  assert.deepEqual(
    view.root.children.map((node) => node.id),
    ["s1", "s2"],
  );
  assert.equal(appears?.id, "s2:t2");
  assert.equal(phrase?.kind, "VerbPhrase");
  assert.equal(phrase?.attrs["level"], "phrase");
  assert.equal(phrase?.attrs["role"], "Root");
  assert.equal(sentence?.id, "s2");
  assert.deepEqual(
    appears?.ancestors().map((node) => node.id),
    ["s2:p3", "s2:p1", "s2", "document"],
  );
  assert.deepEqual(
    view.select("Sentence").map((node) => node.attrs["text"]),
    ["Open Experiments.", "It appears."],
  );
  assert.equal(appears?.refersTo, null);
});

void test("round-trips normalized tree walks and indexes id references only", async () => {
  const document = await readRawFixture("flows.stanza-benepar.linguistics.raw.json");
  const store = v1.fromRawLinguisticsStore({ document });
  const view = v1.hydrateStore(store);
  const indexedIds = indexIds(store);

  assert.deepEqual(walkHydrated(view.root), walkStore(store, store.root));
  assert.equal(
    indexedIds.every((id) => store.nodes[id] !== undefined),
    true,
  );
  assert.equal(
    Object.values(store.indexes.byAttr).every((values) =>
      Object.values(values).every((ids) => ids.every((id) => typeof id === "string")),
    ),
    true,
  );
  assert.deepEqual(
    view.byAttr("deprel", "obj").map((node) => node.id),
    ["s2:t2"],
  );
});

void test("attaches coref refs as ids and hydrates them into live nodes", async () => {
  const document = await readRawFixture("tables.stanza-benepar.linguistics.raw.json");
  const store = v1.fromRawLinguisticsStore({ document });
  const experiments = requireStoreNode(store, "s1:t2");
  const it = requireStoreNode(store, "s2:t1");
  const linked = v1.withCoreference({
    clusters: [
      [
        { span: requireSpan(experiments) },
        {
          confidence: 0.92,
          provenance: "fixture-coref",
          span: requireSpan(it),
        },
      ],
    ],
    store,
  });
  const view = v1.hydrateStore(linked);
  const linkedIt = requireValue(view.node("s2:p2"), "hydrated it");

  assert.equal(linked.nodes["s2:p2"]?.attrs["refersTo"], "s1:t2");
  assert.deepEqual(linked.nodes["s2:p2"]?.attrs["coref"], {
    confidence: 0.92,
    provenance: "fixture-coref",
  });
  assert.equal(linkedIt.refersTo?.id, "s1:t2");
  assert.equal(
    Object.values(linked.indexes.byAttr["refersTo"] ?? {})
      .flat()
      .every((id) => typeof id === "string"),
    true,
  );
});

void test("passes Stanza NER through as entity type attrs", async () => {
  const document = await readRawFixture("tables.stanza-benepar.linguistics.raw.json");
  const sentence = requireValue(document.raw.sentences[0], "first sentence");
  const token = requireValue(sentence.tokens[1], "experiments token");
  const withNer: RawLinguisticsDocumentInput = {
    ...document,
    raw: {
      ...document.raw,
      sentences: [
        {
          ...sentence,
          tokens: [
            ...sentence.tokens.slice(0, 1),
            {
              ...token,
              ner: "ORG",
            },
            ...sentence.tokens.slice(2),
          ],
        },
        ...document.raw.sentences.slice(1),
      ],
    },
  };
  const store = v1.fromRawLinguisticsStore({ document: withNer });
  const experiments = requireStoreNode(store, "s1:t2");

  assert.equal(experiments.attrs["ner"], "ORG");
  assert.deepEqual(experiments.attrs["entity"], {
    type: "ORG",
  });
});

void test("measures normalized store size deterministically", async () => {
  const document = await readRawFixture("tables.stanza-benepar.linguistics.raw.json");
  const first = v1.fromRawLinguisticsStore({ document });
  const second = v1.fromRawLinguisticsStore({ document });

  assert.deepEqual(first, second);
  assert.deepEqual(v1.measureStore(first), {
    byteSize: v1.measureStore(second).byteSize,
    nodeCount: 13,
  });
  assert.equal(v1.measureStore(first).byteSize > 0, true);
});

void test("builds a 25k-node store without quadratic accumulation", () => {
  const document = largeRawDocument(25_000);
  const startedAt = performance.now();
  const first = v1.fromRawLinguisticsStore({ document });
  const elapsedMs = performance.now() - startedAt;
  const second = v1.fromRawLinguisticsStore({ document });

  assert.equal(Object.keys(first.nodes).length, 25_003);
  assert.equal(
    elapsedMs < 1_000,
    true,
    `expected 25k-node store build under 1000ms; got ${elapsedMs.toFixed(2)}ms`,
  );
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.deepEqual(first.indexes.byKind["Other"]?.slice(0, 3), ["s1:t1", "s1:t2", "s1:t3"]);
  assert.deepEqual(idsAtLevel(first, "token").slice(0, 3), ["s1:t1", "s1:t2", "s1:t3"]);
});

void test("preserves linked sections, table rows, and list scope in the store", async () => {
  const content = await readFile("examples/store/cancel-before-shipment.md", "utf8");
  const first = v1.fromRawLinguisticsStore({
    document: rawDocumentFromMarkdown({ content, path: "spec.md" }),
  });
  const second = v1.fromRawLinguisticsStore({
    document: rawDocumentFromMarkdown({ content, path: "spec.md" }),
  });
  const view = v1.hydrateStore(first);
  const linkTargetTexts = [
    "Fill the cancellation details",
    "Review the original payment",
    "Check the reserved items",
  ].map((text) => firstLink(sentenceByText(first, text))["targetText"]);
  const reason = recordAttr(sentenceByText(first, "Changed my mind"), "table");
  const reasonValues = recordValue(reason["rowValues"], "table.rowValues");
  const menuOptionScope = recordAttr(
    sentenceByText(first, 'Click on "Refund to original payment" option'),
    "listItem",
  );
  const notebookScope = recordAttr(
    sentenceByText(first, 'Select "Return to stock" on "Stock action" field'),
    "listItem",
  );
  const giftBoxScope = recordAttr(
    sentenceByText(first, 'Select "Do not return" on "Stock action" field'),
    "listItem",
  );

  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.deepEqual(linkTargetTexts, ["Cancellation details", "Original payment", "Reserved items"]);
  assert.deepEqual(reason["columns"], ["Name", "Value"]);
  assert.equal(reasonValues["Name"], "Cancellation reason");
  assert.equal(reasonValues["Value"], "Changed my mind");
  assert.equal(menuOptionScope["depth"], 2);
  assert.equal(menuOptionScope["parentText"], 'Click on "Cancellation options" menu');
  assert.equal(notebookScope["depth"], 2);
  assert.equal(notebookScope["parentText"], 'On the "Notebook" row:');
  assert.equal(giftBoxScope["depth"], 2);
  assert.equal(giftBoxScope["parentText"], 'On the "Gift box" row:');
  assert.equal(
    view.select("List").some((node) => node.attrs["discourse"] === "Set"),
    true,
  );
  assert.equal(
    Object.values(first.nodes).every(
      (node) => !isLevel(node, "block") || node.attrs["role"] === undefined,
    ),
    true,
  );
  assert.equal(
    roleValues(first).every((role) => grammaticalRoles.has(role)),
    true,
  );
  assert.equal(
    Object.values(first.nodes)
      .filter((node) => isLevel(node, "token") && stringAttr(node, "text").startsWith("FEATURE_"))
      .every((node) => node.attrs["code"] === true),
    true,
  );
});

void test("preserves full GFM markdown parity and inline marks in the store", () => {
  const content = [
    "# GFM",
    "",
    "> Quote with **strong** and [Guide][guide].",
    "",
    "- [x] Done with *emphasis* and `FEATURE_ALPHA`",
    "- [ ] Pending ~~strike~~",
    "",
    "1. Numbered first",
    "2. Numbered second",
    "",
    "```ts",
    "const value = 1",
    "```",
    "",
    "---",
    "",
    "<div>html</div>",
    "",
    "See ![Diagram](./diagram.png) and ![Logo][logo] with footnote[^note].\\",
    "Next line.",
    "",
    '[guide]: ./guide.md "Guide"',
    "[logo]: ./logo.png",
    "[^note]: Footnote *body*.",
  ].join("\n");
  const first = v1.fromRawLinguisticsStore({
    document: rawDocumentFromMarkdown({ content, path: "gfm.md" }),
  });
  const second = v1.fromRawLinguisticsStore({
    document: rawDocumentFromMarkdown({ content, path: "gfm.md" }),
  });
  const view = v1.hydrateStore(first);
  const feature = requireValue(
    Object.values(first.nodes).find(
      (node) => isLevel(node, "token") && node.attrs["text"] === "FEATURE_ALPHA",
    ),
    "FEATURE_ALPHA token",
  );
  const checkedItems = view
    .select("ListItem")
    .map((node) => node.attrs["checked"])
    .filter((checked) => checked !== null);

  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(view.select("Section")[0]?.attrs["discourse"], "Topic");
  assert.equal(view.select("Blockquote").length, 1);
  assert.equal(view.select("Blockquote")[0]?.attrs["discourse"], "Aside");
  assert.equal(view.select("CodeBlock")[0]?.attrs["lang"], "ts");
  assert.equal(view.select("CodeBlock")[0]?.attrs["discourse"], "Literal");
  assert.equal(view.select("ThematicBreak").length, 1);
  assert.equal(view.select("ThematicBreak")[0]?.attrs["discourse"], "TopicShift");
  assert.equal(view.select("HtmlBlock").length, 1);
  assert.equal(view.select("FootnoteDefinition").length, 1);
  assert.equal(view.select("FootnoteDefinition")[0]?.attrs["discourse"], "Note");
  assert.equal(view.select("LinkDefinition").length, 2);
  assert.equal(
    view.select("Link").every((node) => node.attrs["discourse"] === "Reference"),
    true,
  );
  assert.equal(
    view.select("List").some((node) => node.attrs["discourse"] === "Checklist"),
    true,
  );
  assert.equal(
    view.select("List").some((node) => node.attrs["discourse"] === "Sequence"),
    true,
  );
  assert.deepEqual(checkedItems, [true, false]);
  assert.equal(feature.attrs["code"], true);
  assert.equal(
    Object.values(first.nodes).some(
      (node) => isLevel(node, "token") && node.attrs["strong"] === true,
    ),
    true,
  );
  assert.equal(
    Object.values(first.nodes).some(
      (node) => isLevel(node, "token") && node.attrs["strikethrough"] === true,
    ),
    true,
  );
});

async function readRawFixture(name: string): Promise<RawLinguisticsDocumentInput> {
  return JSON.parse(
    await readFile(`packages/cli/fixtures/a1-real-output/${name}`, "utf8"),
  ) as RawLinguisticsDocumentInput;
}

function largeRawDocument(tokenCount: number): RawLinguisticsDocumentInput {
  const text = largeText(tokenCount);
  const id = "large.md#sentence-1";

  return {
    raw: {
      sentences: [
        {
          constituency: null,
          diagnostics: [],
          id,
          text,
          tokens: Array.from({ length: tokenCount }, (_, index) => largeToken(index)),
        },
      ],
    },
    sentenceSourceMap: [
      {
        headingPath: [],
        id,
        index: 0,
        markdownKind: "statement",
        span: {
          end: text.length,
          start: 0,
        },
        text,
      },
    ],
    source: {
      lineCount: 1,
      path: "large.md",
    },
  };
}

function goldenRawDocument(): RawLinguisticsDocumentInput {
  const text = "Cats sleep.";
  const id = "fixture#sentence-1";

  return {
    raw: {
      sentences: [
        {
          constituency: {
            format: "ptb",
            parse: "(S (NP (NNS Cats)) (VP (VBP sleep)) (. .))",
          },
          diagnostics: [],
          id,
          text,
          tokens: [
            {
              deprel: "nsubj",
              head: 1,
              index: 0,
              lemma: "cat",
              morph: {
                Number: "Plur",
              },
              pos: "NOUN",
              span: {
                end: 4,
                start: 0,
              },
              tag: "NNS",
              text: "Cats",
            },
            {
              deprel: "root",
              head: null,
              index: 1,
              lemma: "sleep",
              morph: {
                VerbForm: "Fin",
              },
              pos: "VERB",
              span: {
                end: 10,
                start: 5,
              },
              tag: "VBP",
              text: "sleep",
            },
            {
              deprel: "punct",
              head: 1,
              index: 2,
              lemma: ".",
              morph: {},
              pos: "PUNCT",
              span: {
                end: 11,
                start: 10,
              },
              tag: ".",
              text: ".",
            },
          ],
        },
      ],
    },
    sentenceSourceMap: [
      {
        headingPath: [],
        id,
        index: 0,
        markdownKind: "statement",
        span: {
          end: text.length,
          start: 0,
        },
        text,
      },
    ],
    source: {
      lineCount: 1,
      path: "golden.md",
    },
  };
}

function rawDocumentFromMarkdown(input: {
  readonly content: string;
  readonly path: string;
}): RawLinguisticsDocumentInput {
  const stub = v1.fromMarkdownDocument({ content: input.content, path: input.path });
  const sentenceSourceMap = stub.root.edges.map((edge, index) =>
    sourceFromMarkdownSentence({
      index,
      node: edge.node,
      path: input.path,
    }),
  );

  return {
    ...(dataAttr(stub.root.attrs["markdownNodes"]) === undefined
      ? {}
      : {
          markdown: {
            nodes: arrayValue(stub.root.attrs["markdownNodes"], "markdownNodes").map((item) =>
              markdownNodeValue(item),
            ),
          },
        }),
    raw: {
      sentences: sentenceSourceMap.map(rawSentence),
    },
    sentenceSourceMap,
    source: stub.source,
  };
}

function sourceFromMarkdownSentence(input: {
  readonly index: number;
  readonly node: Node;
  readonly path: string;
}): RawLinguisticsSentenceSourceInput {
  return {
    headingPath: stringArrayValue(input.node.attrs["headingPath"], "headingPath"),
    id: `${input.path}#sentence-${String(input.index + 1)}`,
    index: input.index,
    ...(dataAttr(input.node.attrs["inlineMarks"]) === undefined
      ? {}
      : { inlineMarks: dataAttr(input.node.attrs["inlineMarks"]) }),
    ...(dataAttr(input.node.attrs["links"]) === undefined
      ? {}
      : { links: dataAttr(input.node.attrs["links"]) }),
    ...(dataAttr(input.node.attrs["listItem"]) === undefined
      ? {}
      : { listItem: dataAttr(input.node.attrs["listItem"]) }),
    markdownKind: stringValue(input.node.attrs["markdownKind"], "markdownKind"),
    ...(Array.isArray(input.node.sourceRanges) ? { sourceRanges: input.node.sourceRanges } : {}),
    ...(typeof input.node.attrs["markdownSemanticId"] === "string"
      ? { markdownSemanticId: input.node.attrs["markdownSemanticId"] }
      : {}),
    span: input.node.span,
    ...(dataAttr(input.node.attrs["table"]) === undefined
      ? {}
      : { table: dataAttr(input.node.attrs["table"]) }),
    text: input.node.text,
  };
}

function rawSentence(source: RawLinguisticsSentenceSourceInput): {
  readonly constituency: null;
  readonly diagnostics: readonly [];
  readonly id: string;
  readonly text: string;
  readonly tokens: readonly RawTokenInput[];
} {
  const tokens = Array.from(source.text.matchAll(/\S+/gu), (match, index) => ({
    deprel: index === 0 ? "root" : "dep",
    head: index === 0 ? null : 0,
    index,
    lemma: match[0],
    morph: {},
    pos: "X",
    span: {
      end: (match.index ?? 0) + match[0].length,
      start: match.index ?? 0,
    },
    tag: "X",
    text: match[0],
  }));

  return {
    constituency: null,
    diagnostics: [],
    id: source.id,
    text: source.text,
    tokens,
  };
}

function largeText(tokenCount: number): string {
  return Array.from({ length: tokenCount }, () => "x").join(" ");
}

function largeToken(index: number): RawTokenInput {
  return {
    deprel: index === 0 ? "root" : "dep",
    head: index === 0 ? null : 0,
    index,
    lemma: "x",
    morph: {},
    pos: "X",
    span: {
      end: index * 2 + 1,
      start: index * 2,
    },
    tag: "X",
    text: "x",
  };
}

function requireStoreNode(store: AstStore, id: AstStoreNodeId): AstStoreNode {
  return requireValue(store.nodes[id], `store node ${id}`);
}

function sentenceByText(store: AstStore, text: string): AstStoreNode {
  return requireValue(
    Object.values(store.nodes).find(
      (node) => node.kind === "Sentence" && node.attrs["text"] === text,
    ),
    `sentence "${text}"`,
  );
}

function firstLink(node: AstStoreNode): Record<string, unknown> {
  const [link] = arrayValue(node.attrs["links"], "links");

  return recordValue(link, "links[0]");
}

function recordAttr(node: AstStoreNode, key: string): Record<string, unknown> {
  return recordValue(node.attrs[key], key);
}

function stringAttr(node: AstStoreNode, key: string): string {
  return stringValue(node.attrs[key], key);
}

function recordValue(value: unknown, label: string): Record<string, unknown> {
  if (!isUnknownRecord(value)) {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function arrayValue(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function dataAttr(value: unknown): RawLinguisticsSentenceSourceInput["links"] {
  return isDataValue(value) ? value : undefined;
}

function markdownNodeValue(
  value: unknown,
): NonNullable<RawLinguisticsDocumentInput["markdown"]>["nodes"][number] {
  const record = recordValue(value, "markdown node");
  const attrs = dataRecordValue(record["attrs"], "markdown node attrs");
  const raw = dataRecordValue(record["raw"], "markdown node raw");
  const children = stringArrayValue(record["children"], "markdown node children");
  const span =
    record["span"] === null ? null : spanRecordValue(record["span"], "markdown node span");

  return {
    attrs,
    children,
    id: stringValue(record["id"], "markdown node id"),
    kind: stringValue(record["kind"], "markdown node kind"),
    parent:
      record["parent"] === null ? null : stringValue(record["parent"], "markdown node parent"),
    raw,
    sentenceIndex:
      record["sentenceIndex"] === null
        ? null
        : numberValue(record["sentenceIndex"], "markdown node sentenceIndex"),
    span,
    text: stringValue(record["text"], "markdown node text"),
  };
}

function dataRecordValue(value: unknown, label: string): Record<string, DataValue> {
  const record = recordValue(value, label);

  if (!Object.values(record).every(isDataValue)) {
    throw new Error(`missing ${label}`);
  }

  return record as Record<string, DataValue>;
}

function numberValue(value: unknown, label: string): number {
  if (typeof value !== "number") {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function spanRecordValue(
  value: unknown,
  label: string,
): {
  readonly end: number;
  readonly start: number;
} {
  const record = recordValue(value, label);

  return {
    end: numberValue(record["end"], `${label}.end`),
    start: numberValue(record["start"], `${label}.start`),
  };
}

function stringArrayValue(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function isDataValue(value: unknown): value is RawLinguisticsSentenceSourceInput["links"] {
  return (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string" ||
    (Array.isArray(value) && value.every(isDataValue)) ||
    (isUnknownRecord(value) && Object.values(value).every(isDataValue))
  );
}

function requireValue<T>(value: T | null | undefined, label: string): T {
  if (value === undefined || value === null) {
    throw new Error(`missing ${label}`);
  }

  return value;
}

function requireSpan(node: AstStoreNode): {
  readonly end: number;
  readonly start: number;
} {
  const { ["span"]: span } = node.attrs;

  if (!isSpanRecord(span)) {
    throw new Error(`missing span for ${node.id}`);
  }

  return {
    end: span.end,
    start: span.start,
  };
}

function isSpanRecord(value: unknown): value is {
  readonly end: number;
  readonly start: number;
} {
  return (
    isUnknownRecord(value) && typeof value["start"] === "number" && typeof value["end"] === "number"
  );
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

function childLinks(store: AstStore): readonly {
  readonly child: AstStoreNodeId;
  readonly parent: AstStoreNodeId;
}[] {
  return Object.values(store.nodes).flatMap((node) =>
    node.children.map((child) => ({
      child,
      parent: node.id,
    })),
  );
}

function walkHydrated(node: HydratedAstStoreNode): readonly AstStoreNodeId[] {
  return [node.id, ...node.children.flatMap(walkHydrated)];
}

function walkStore(store: AstStore, id: AstStoreNodeId): readonly AstStoreNodeId[] {
  const node = store.nodes[id];

  return node === undefined
    ? []
    : [id, ...node.children.flatMap((child) => walkStore(store, child))];
}

function indexIds(store: AstStore): readonly AstStoreNodeId[] {
  return [
    ...Object.values(store.indexes.byKind).flat(),
    ...Object.values(store.indexes.byAttr).flatMap((values) => Object.values(values).flat()),
  ];
}

function idsAtLevel(store: AstStore, level: string): readonly AstStoreNodeId[] {
  return store.indexes.byAttr["level"]?.[level] ?? [];
}

function isLevel(node: AstStoreNode, level: string): boolean {
  return node.attrs["level"] === level;
}

function roleValues(store: AstStore): readonly string[] {
  return Object.values(store.nodes).flatMap((node) =>
    typeof node.attrs["role"] === "string" ? [node.attrs["role"]] : [],
  );
}

const grammaticalRoles = new Set([
  "Appositive",
  "Auxiliary",
  "Case",
  "ClausalComplement",
  "Conjunct",
  "Coordinator",
  "Copula",
  "Dependent",
  "Determiner",
  "Expletive",
  "IndirectObject",
  "Marker",
  "Modifier",
  "Negation",
  "Object",
  "Oblique",
  "Punctuation",
  "Root",
  "Subject",
  "Vocative",
]);
