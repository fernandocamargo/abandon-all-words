import { readFile } from "node:fs/promises";

import type { SourceAnchor, SourceDocument } from "@aaw/core/source/types";
import {
  surface,
  tree,
  type SemanticNode,
  type SemanticTree,
  type SurfaceArtifact,
} from "@aaw/markdown";
import { v1 } from "@aaw/prose-ast";
import type { Diagnostic, Document, Node, Span } from "@aaw/prose-ast/v1/index";

export const parsedSpecSchemaVersion = "parsed-spec/v0" as const;

export type ParsedSpecSchemaVersion = typeof parsedSpecSchemaVersion;

export type ParsedSpec = {
  readonly schemaVersion: ParsedSpecSchemaVersion;
  readonly source: {
    readonly lineCount: number;
    readonly path: string;
  };
  readonly structure: {
    readonly semanticTree: SemanticTree;
    readonly surface: SurfaceArtifact;
  };
  readonly ast: Document;
  readonly statements: readonly ParsedStatement[];
  readonly diagnostics: readonly Diagnostic[];
};

export type ParsedStatement = {
  readonly id: string;
  readonly index: number;
  readonly text: string;
  readonly anchor: SourceAnchor;
  readonly headingPath: readonly string[];
  readonly markdownKind: string;
  readonly ast: Node;
  readonly diagnostics: readonly Diagnostic[];
};

export async function parseSpec(path: string): Promise<ParsedSpec> {
  return parseSpecDocument({
    content: await readFile(path, "utf8"),
    path,
  });
}

export function parseSpecDocument(document: SourceDocument): ParsedSpec {
  const surfaceArtifact = surface.parse(document);
  const semanticTree = tree.sectionize({ document });
  const ast = v1.fromMarkdownDocument(document);
  const statementsById = new Map(
    statementNodes(semanticTree.root).map((statement) => [statement.id, statement]),
  );
  const statements = ast.root.edges.map((edge, index) =>
    parsedStatement({
      ast: edge.node,
      document,
      index,
      semanticStatement: statementFor({ ast: edge.node, statementsById }),
    }),
  );

  return {
    ast,
    diagnostics: diagnosticsFor(ast),
    schemaVersion: parsedSpecSchemaVersion,
    source: ast.source,
    statements,
    structure: {
      semanticTree,
      surface: surfaceArtifact,
    },
  };
}

function parsedStatement(input: {
  readonly ast: Node;
  readonly document: SourceDocument;
  readonly index: number;
  readonly semanticStatement: SemanticNode | undefined;
}): ParsedStatement {
  return {
    anchor: input.semanticStatement?.anchor ?? anchorFromSpan(input.document, input.ast.span),
    ast: input.ast,
    diagnostics: input.ast.diagnostics,
    headingPath: stringArray(input.ast.attrs["headingPath"]),
    id:
      input.semanticStatement?.id ?? `${input.document.path}#statement-${String(input.index + 1)}`,
    index: input.index,
    markdownKind: stringValue(input.ast.attrs["markdownKind"], "statement"),
    text: input.ast.text,
  };
}

function statementFor(input: {
  readonly ast: Node;
  readonly statementsById: ReadonlyMap<string, SemanticNode>;
}): SemanticNode | undefined {
  const semanticId = input.ast.attrs["markdownSemanticId"];

  return typeof semanticId === "string" ? input.statementsById.get(semanticId) : undefined;
}

function statementNodes(node: SemanticNode): readonly SemanticNode[] {
  return [
    ...(node.kind === "statement" ? [node] : []),
    ...node.children.flatMap((child) => statementNodes(child)),
  ];
}

function diagnosticsFor(ast: Document): readonly Diagnostic[] {
  return [
    ...ast.root.diagnostics,
    ...ast.root.edges
      .flatMap((edge) => [edge.node, ...descendants(edge.node)])
      .flatMap((node) => node.diagnostics),
  ];
}

function descendants(node: Node): readonly Node[] {
  return node.edges.flatMap((edge) => [edge.node, ...descendants(edge.node)]);
}

function anchorFromSpan(document: SourceDocument, span: Span | null): SourceAnchor {
  const sourceSpan = span ?? { start: 0, end: document.content.length };

  return {
    path: document.path,
    start: pointFor(document.content, sourceSpan.start),
    end: pointFor(document.content, sourceSpan.end),
  };
}

function pointFor(content: string, offset: number): SourceAnchor["start"] {
  const safeOffset = Math.max(0, Math.min(content.length, offset));
  const lines = content.slice(0, safeOffset).split("\n");

  return {
    column: (lines.at(-1)?.length ?? 0) + 1,
    line: lines.length,
    offset: safeOffset,
  };
}

function stringArray(value: unknown): readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : [];
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}
