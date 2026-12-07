import type { DataRecord } from "@aaw/core/schema/types";
import type { SourceDocument, SourceAnchor } from "@aaw/core/source/types";

export type SourcePoint = SourceAnchor["start"];

export const structuralKinds = [
  "document",
  "section",
  "statementList",
  "statement",
  "table",
  "tableRow",
  "tableCell",
  "link",
  "blockquote",
  "codeBlock",
  "thematicBreak",
  "htmlBlock",
  "footnoteDefinition",
  "linkDefinition",
] as const;

export type StructuralNodeKind = (typeof structuralKinds)[number];

export type SemanticTree = {
  readonly schemaVersion: "tree/v0";
  readonly source: {
    readonly path: string;
    readonly lineCount: number;
  };
  readonly language: string;
  readonly root: SemanticNode;
};

export type SemanticNode = {
  readonly id: string;
  readonly kind: StructuralNodeKind;
  readonly anchor: SourceAnchor;
  readonly headingPath: readonly string[];
  readonly text: string;
  /**
   * Internal positional aid for mapping rendered text offsets back to source anchors.
   * It is derived from Markdown source, not semantic metadata.
   *
   * @internal
   */
  readonly textMap?: readonly SourcePoint[];
  readonly children: readonly SemanticNode[];
  readonly role?: string;
  readonly meta?: DataRecord;
};

export type SectionizeInput = {
  readonly document: SourceDocument;
  readonly language?: string;
};
