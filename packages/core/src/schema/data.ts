import type { DataRecord, DataValue } from "./types.js";

export function isRecord(value: unknown): value is DataRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.values(value).every(isValue)
  );
}

export function isValue(value: unknown): value is DataValue {
  return (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    isNumber(value) ||
    (Array.isArray(value) && value.every(isValue)) ||
    isRecord(value)
  );
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
