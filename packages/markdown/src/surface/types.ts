import type { SourceAnchor } from "@aaw/core/source/types";

export type { SourceAnchor, SourceDocument } from "@aaw/core/source/types";

export type SurfaceArtifact = {
  readonly schemaVersion: "surface/v0";
  readonly source: {
    readonly path: string;
    readonly lineCount: number;
  };
  readonly blocks: readonly SurfaceBlock[];
};

export type SurfaceBlock = SurfaceHeading | SurfaceParagraph | SurfaceListItem | SurfaceTable;

type SurfaceBase = {
  readonly id: string;
  readonly anchor: SourceAnchor;
  readonly headingPath: readonly string[];
};

export type SurfaceHeading = SurfaceBase & {
  readonly kind: "heading";
  readonly depth: number;
  readonly text: string;
  readonly headingPath: readonly string[];
};

export type SurfaceParagraph = SurfaceBase & {
  readonly kind: "paragraph";
  readonly text: string;
};

export type SurfaceListItem = SurfaceBase & {
  readonly kind: "listItem";
  readonly text: string;
  readonly ordered: boolean;
};

export type SurfaceTable = SurfaceBase & {
  readonly kind: "table";
  readonly header: readonly SurfaceTableCell[];
  readonly rows: readonly SurfaceTableRow[];
};

export type SurfaceTableRow = {
  readonly id: string;
  readonly anchor: SourceAnchor;
  readonly cells: readonly SurfaceTableCell[];
};

export type SurfaceTableCell = {
  readonly id: string;
  readonly anchor: SourceAnchor;
  readonly text: string;
};
