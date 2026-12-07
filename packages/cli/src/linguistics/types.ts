import type { DataValue } from "@aaw/core/schema/types";
import type { Span } from "@aaw/prose-ast/v1/index";

export const rawLinguisticsSchemaVersion = "linguistics/raw-document/v0" as const;
export const rawToolSchemaVersion = "linguistics/raw/v0" as const;

export type RawLinguisticsToolOptions = {
  readonly args: readonly string[];
  readonly command: string;
};

export type RawLinguisticsSentenceInput = {
  readonly id: string;
  readonly text: string;
};

export type RawLinguisticsRequest = {
  readonly requestId: string;
  readonly sentences: readonly RawLinguisticsSentenceInput[];
};

export type RawLinguisticsDiagnostic = {
  readonly code: string;
  readonly message: string;
  readonly severity: "info" | "warn" | "error";
  readonly span?: Span | undefined;
};

export type RawLinguisticsToken = {
  readonly deprel: string;
  readonly diagnostics?: readonly RawLinguisticsDiagnostic[] | undefined;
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

export type RawLinguisticsConstituency = {
  readonly format: "ptb";
  readonly parse: string;
} | null;

export type RawLinguisticsSentence = {
  readonly constituency: RawLinguisticsConstituency;
  readonly diagnostics: readonly RawLinguisticsDiagnostic[];
  readonly id: string;
  readonly text: string;
  readonly tokens: readonly RawLinguisticsToken[];
};

export type RawLinguisticsBatch = {
  readonly diagnostics: readonly RawLinguisticsDiagnostic[];
  readonly requestId: string;
  readonly schemaVersion: typeof rawToolSchemaVersion;
  readonly sentences: readonly RawLinguisticsSentence[];
  readonly tool: Record<string, unknown>;
};

export type RawMarkdownStructure = {
  readonly nodes: readonly RawMarkdownNode[];
};

export type RawMarkdownNode = {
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

export type RawLinguisticsSentenceSource = {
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

export type RawLinguisticsDocument = {
  readonly markdown?: RawMarkdownStructure | undefined;
  readonly schemaVersion: typeof rawLinguisticsSchemaVersion;
  readonly source: {
    readonly contentHash: string;
    readonly lineCount: number;
    readonly path: string;
  };
  readonly sentenceSourceMap: readonly RawLinguisticsSentenceSource[];
  readonly raw: RawLinguisticsBatch;
};

export type RawLinguisticsDocumentJob = {
  readonly content: string;
  readonly sentenceSourceMap?: readonly RawLinguisticsSentenceSource[] | undefined;
  readonly sentences?: readonly RawLinguisticsSentenceInput[] | undefined;
  readonly sourcePath: string;
};

export type RawLinguisticsDocumentOutput = {
  readonly document: RawLinguisticsDocument;
  readonly outputPath: string;
  readonly sourcePath: string;
};
