import { parse } from "./surface/analyze.js";
import { discover, read } from "./surface/discover.js";
import { anchorFor, rangeAnchor, render, renderedAnchor, sentenceSpans } from "./tree/positions.js";
import { sectionize } from "./tree/sectionize.js";
import { structuralKinds } from "./tree/types.js";

export { parse, discover, read, anchorFor, rangeAnchor, render, renderedAnchor, sentenceSpans };
export { sectionize, structuralKinds };
export const surface = {
  discover,
  parse,
  read,
};
export const tree = {
  sectionize,
  structuralKinds,
};
export type * from "./surface/types.js";
export type * from "./tree/types.js";
