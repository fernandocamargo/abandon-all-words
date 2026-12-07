export type SourceAnchor = {
  readonly path: string;
  readonly start: {
    readonly line: number;
    readonly column: number;
    readonly offset?: number;
  };
  readonly end: {
    readonly line: number;
    readonly column: number;
    readonly offset?: number;
  };
};

export type SourceDocument = {
  readonly path: string;
  readonly content: string;
};

export type SourceReference = {
  readonly anchor: SourceAnchor;
  readonly text: string;
};
