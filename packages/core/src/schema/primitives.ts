import {
  custom,
  exactOptional as optional,
  integer,
  minValue,
  nonEmpty,
  number,
  picklist,
  pipe,
  strictObject,
  string,
} from "valibot";

import { isRecord } from "./data.js";
import type { DataRecord } from "./types.js";

export const nonEmptyString = pipe(string(), nonEmpty());
export const oneBasedInteger = pipe(number(), integer(), minValue(1));
export const zeroBasedInteger = pipe(number(), integer(), minValue(0));
export const dataRecord = custom<DataRecord>(isRecord, "Expected plain semantic data.");
export const severities = ["info", "warning", "error"] as const;
export const severity = picklist(severities);

export const point = strictObject({
  line: oneBasedInteger,
  column: oneBasedInteger,
  offset: optional(zeroBasedInteger),
});

export const anchor = strictObject({
  path: nonEmptyString,
  start: point,
  end: point,
});

export const source = strictObject({
  anchor,
  text: string(),
});
