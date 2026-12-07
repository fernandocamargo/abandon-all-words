import type { DataRecord, DataValue } from "@aaw/core/schema/types";

import { dependencyEdgeRels, linguisticNodeKinds } from "./kinds.js";

export const schemaVersion = "prose-ast/v1" as const;

export const nodeKinds = ["Document", "Sentence", ...linguisticNodeKinds] as const;
export const edgeRels = ["sentence", "child", ...dependencyEdgeRels] as const;
// Real producers today: "grammar" (Stanza+benepar fusion) and "deep-grammar" (A2 verdict
// artifacts). "lemmatizer" and "llm" are reserved future producers; the shipped normalizer rewrites
// parser input from a frozen cache and is not a Node.provenance producer.
export const provenances = ["grammar", "lemmatizer", "llm", "deep-grammar"] as const;
export const diagnosticSeverities = ["info", "warn", "error"] as const;

export type SchemaVersion = typeof schemaVersion;
export type NodeKind = (typeof nodeKinds)[number];
export type EdgeRel = (typeof edgeRels)[number];
export type Provenance = (typeof provenances)[number];
export type DiagnosticSeverity = (typeof diagnosticSeverities)[number];

export type Span = {
  readonly start: number;
  readonly end: number;
};

export type Attrs = Record<string, DataValue>;

export type Diagnostic = {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly span?: Span | undefined;
};

export type Edge = {
  readonly rel: EdgeRel;
  readonly node: Node;
};

export type Node = {
  readonly id?: string | undefined;
  readonly kind: NodeKind;
  readonly text: string;
  readonly span: Span | null;
  readonly sourceRanges?: readonly Span[] | undefined;
  readonly attrs: Attrs;
  readonly edges: readonly Edge[];
  readonly diagnostics: readonly Diagnostic[];
  readonly confidence: number;
  readonly provenance: Provenance;
};

export type Document = {
  readonly schemaVersion: SchemaVersion;
  readonly source: {
    readonly path: string;
    readonly lineCount: number;
  };
  readonly root: Node;
};

export type StatementMeta = DataRecord & {
  readonly headingPath: DataValue;
  readonly index: number;
  readonly markdownKind: string;
};
