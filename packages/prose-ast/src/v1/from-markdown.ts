import type { DataRecord, DataValue } from "@aaw/core/schema/types";
import type { SourceAnchor, SourceDocument } from "@aaw/core/source/types";
import { sectionize } from "@aaw/markdown/tree/sectionize";
import type { SemanticNode, SourcePoint } from "@aaw/markdown/tree/types";

import {
  schemaVersion,
  type Document,
  type Edge,
  type Node,
  type Span,
  type StatementMeta,
} from "./types.js";

const fullConfidence = 1;

export function fromMarkdownDocument(document: SourceDocument): Document {
  const semanticTree = sectionize({ document });
  const statements = statementNodes(semanticTree.root);
  const statementIndex = new Map(statements.map((statement, index) => [statement.id, index]));
  const sentenceEdges = statements.map((statement, index) =>
    edge("sentence", sentenceNode({ document, index, root: semanticTree.root, statement })),
  );

  return {
    schemaVersion,
    source: {
      path: document.path,
      lineCount: semanticTree.source.lineCount,
    },
    root: {
      kind: "Document",
      text: statements.map((statement) => statement.text).join("\n"),
      span: {
        start: 0,
        end: document.content.length,
      },
      attrs: {
        level: "document",
        markdownNodes: markdownNodes({
          root: semanticTree.root,
          statementIndex,
        }),
      },
      edges: sentenceEdges,
      diagnostics: [],
      confidence: fullConfidence,
      provenance: "grammar",
    },
  };
}

function sentenceNode(input: {
  readonly document: SourceDocument;
  readonly index: number;
  readonly root: SemanticNode;
  readonly statement: SemanticNode;
}): Node {
  const span = spanFromAnchor(input.statement.anchor);
  const sourceRanges = sourceRangesFor({
    source: input.document.content,
    sourceSpan: span,
    statement: input.statement,
  });

  return {
    kind: "Sentence",
    text: input.statement.text,
    span,
    ...(sourceRanges === undefined ? {} : { sourceRanges }),
    attrs: statementAttrs({
      index: input.index,
      root: input.root,
      statement: input.statement,
    }),
    edges: [],
    diagnostics: [],
    confidence: fullConfidence,
    provenance: "grammar",
  };
}

function statementAttrs(input: {
  readonly index: number;
  readonly root: SemanticNode;
  readonly statement: SemanticNode;
}): StatementMeta {
  const links = linkFacts({ root: input.root, statement: input.statement });

  return {
    headingPath: input.statement.headingPath,
    index: input.index,
    level: "statement",
    markdownSemanticId: input.statement.id,
    markdownKind: input.statement.kind,
    ...(links.length === 0 ? {} : { links }),
    ...structureAttrs(input.statement.meta),
    ...withoutRole(input.statement.meta),
  };
}

function structureAttrs(meta: DataRecord | undefined): DataRecord {
  return {
    ...(meta?.["inlineMarks"] === undefined ? {} : { inlineMarks: meta["inlineMarks"] }),
    ...(meta?.["table"] === undefined ? {} : { table: meta["table"] }),
    ...(meta?.["source"] === "listItem"
      ? {
          listItem: {
            checked: meta["checked"] ?? null,
            depth: meta["depth"] ?? 1,
            ordinal: meta["ordinal"] ?? null,
            ...(typeof meta["parentId"] === "string" ? { parentId: meta["parentId"] } : {}),
            ...(typeof meta["parentText"] === "string" ? { parentText: meta["parentText"] } : {}),
          },
        }
      : {}),
  };
}

function markdownNodes(input: {
  readonly root: SemanticNode;
  readonly statementIndex: ReadonlyMap<string, number>;
}): readonly DataRecord[] {
  return input.root.children.flatMap((child) =>
    markdownNodeFacts({
      node: child,
      parent: null,
      statementIndex: input.statementIndex,
    }),
  );
}

function markdownNodeFacts(input: {
  readonly node: SemanticNode;
  readonly parent: string | null;
  readonly statementIndex: ReadonlyMap<string, number>;
}): readonly DataRecord[] {
  const current = markdownNodeFact(input);
  const childParent = current === undefined ? input.parent : input.node.id;
  const children = input.node.children.flatMap((child) =>
    markdownNodeFacts({
      node: child,
      parent: childParent,
      statementIndex: input.statementIndex,
    }),
  );

  return current === undefined ? children : [current, ...children];
}

function markdownNodeFact(input: {
  readonly node: SemanticNode;
  readonly parent: string | null;
  readonly statementIndex: ReadonlyMap<string, number>;
}): DataRecord | undefined {
  const kind = markdownKind(input.node);

  if (kind === null) {
    return undefined;
  }

  return {
    attrs: markdownNodeAttrs(input.node),
    children: input.node.children.map((child) => child.id),
    id: input.node.id,
    kind,
    parent: input.parent,
    raw: {
      mdastType: stringValue(input.node.meta?.["mdastType"]),
      semanticKind: input.node.kind,
    },
    sentenceIndex: input.statementIndex.get(input.node.id) ?? null,
    span: spanRecord(spanFromAnchor(input.node.anchor)),
    text: input.node.text,
  };
}

function markdownKind(node: SemanticNode): string | null {
  switch (node.kind) {
    case "section":
      return "Section";
    case "statementList":
      return node.meta?.["source"] === "list" ? "List" : "Paragraph";
    case "statement":
      return node.meta?.["source"] === "listItem" ? "ListItem" : null;
    case "table":
      return "Table";
    case "tableRow":
      return "TableRow";
    case "tableCell":
      return "TableCell";
    case "link":
      return "Link";
    case "blockquote":
      return "Blockquote";
    case "codeBlock":
      return "CodeBlock";
    case "thematicBreak":
      return "ThematicBreak";
    case "htmlBlock":
      return "HtmlBlock";
    case "footnoteDefinition":
      return "FootnoteDefinition";
    case "linkDefinition":
      return "LinkDefinition";
    case "document":
      return "Document";
    default:
      return null;
  }
}

function markdownNodeAttrs(node: SemanticNode): DataRecord {
  const discourse = discourseFor(node);

  return {
    headingPath: node.headingPath,
    markdownKind: node.kind,
    ...withoutRole(node.meta),
    ...(discourse === null ? {} : { discourse }),
  };
}

function withoutRole(meta: DataRecord | undefined): DataRecord {
  return Object.fromEntries(Object.entries(meta ?? {}).filter(([key]) => key !== "role"));
}

function discourseFor(node: SemanticNode): string | null {
  switch (markdownKind(node)) {
    case "Blockquote":
      return "Aside";
    case "CodeBlock":
      return "Literal";
    case "FootnoteDefinition":
      return "Note";
    case "Link":
      return "Reference";
    case "List":
      return listDiscourse(node);
    case "Section":
      return "Topic";
    case "ThematicBreak":
      return "TopicShift";
    default:
      return null;
  }
}

function listDiscourse(node: SemanticNode): "Checklist" | "Sequence" | "Set" {
  if (
    node.children.some(
      (child) => child.meta?.["checked"] !== null && child.meta?.["checked"] !== undefined,
    )
  ) {
    return "Checklist";
  }

  // This reflects the author's Markdown markup, not inferred intent or execution order.
  return node.meta?.["ordered"] === true ? "Sequence" : "Set";
}

function linkFacts(input: {
  readonly root: SemanticNode;
  readonly statement: SemanticNode;
}): readonly DataRecord[] {
  return input.statement.children
    .filter((child) => child.kind === "link")
    .map((link) => linkFact({ link, root: input.root }));
}

function linkFact(input: { readonly link: SemanticNode; readonly root: SemanticNode }): DataRecord {
  const url = stringValue(input.link.meta?.["url"]);
  const resolved = url.startsWith("#") ? sectionByAnchor(input.root, url) : undefined;

  return {
    text: input.link.text,
    target: resolved?.id ?? url,
    url,
    ...(resolved === undefined
      ? {}
      : {
          targetHeadingPath: resolved.headingPath,
          targetKind: "section",
          targetText: resolved.text,
        }),
  };
}

function sectionByAnchor(root: SemanticNode, target: string): SemanticNode | undefined {
  const slug = target.replace(/^#/u, "");

  return descendants(root).find(
    (node) => node.kind === "section" && sectionSlug(node.text) === slug,
  );
}

function sectionSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .replace(/\s+/gu, "-");
}

function descendants(node: SemanticNode): readonly SemanticNode[] {
  return [node, ...node.children.flatMap(descendants)];
}

function stringValue(value: DataValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function sourceRangesFor(input: {
  readonly source: string;
  readonly sourceSpan: Span | null;
  readonly statement: SemanticNode;
}): readonly Span[] | undefined {
  const { textMap } = input.statement;

  if (input.sourceSpan === null || textMap === undefined) {
    return undefined;
  }

  const offsets = sourceOffsets(textMap);

  if (offsets.length !== input.statement.text.length) {
    return undefined;
  }

  if (input.source.slice(input.sourceSpan.start, input.sourceSpan.end) === input.statement.text) {
    return undefined;
  }

  return offsets.map((offset) => ({
    start: offset,
    end: offset + 1,
  }));
}

function sourceOffsets(points: readonly SourcePoint[]): readonly number[] {
  return points.flatMap((point) => (point.offset === undefined ? [] : [point.offset]));
}

function spanFromAnchor(anchor: SourceAnchor): Span | null {
  const start = anchor.start.offset;
  const end = anchor.end.offset;

  return start === undefined || end === undefined ? null : { start, end };
}

function spanRecord(span: Span | null): DataRecord | null {
  return span === null
    ? null
    : {
        end: span.end,
        start: span.start,
      };
}

function statementNodes(node: SemanticNode): readonly SemanticNode[] {
  return [
    ...(isStatementNode(node) ? [node] : []),
    ...node.children.flatMap((child) => statementNodes(child)),
  ];
}

function isStatementNode(node: SemanticNode): boolean {
  return node.kind === "statement" || (node.kind === "tableCell" && node.meta?.["header"] !== true);
}

function edge(rel: "sentence", node: Node): Edge {
  return { rel, node };
}
