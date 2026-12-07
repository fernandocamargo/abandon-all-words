import type { RawLinguisticsDocument, RawLinguisticsDocumentJob } from "./types.js";

export type IndexedRawLinguisticsJob = {
  readonly index: number;
  readonly job: RawLinguisticsDocumentJob;
};

export type IndexedRawLinguisticsOutput = {
  readonly index: number;
  readonly output: RawLinguisticsDocument;
};
