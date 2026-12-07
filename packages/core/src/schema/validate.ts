import {
  safeParse as safeParseSchema,
  type BaseIssue,
  type BaseSchema,
  type InferOutput,
  type IssuePathItem,
} from "valibot";

import type { ValidationIssue, ValidationResult } from "./types.js";

type Schema = BaseSchema<unknown, unknown, BaseIssue<unknown>>;

type Input<TSchema extends Schema> = {
  readonly schema: TSchema;
  readonly value: unknown;
};

export function safeParse<TSchema extends Schema>(
  input: Input<TSchema>,
): ValidationResult<InferOutput<TSchema>> {
  const result = safeParseSchema(input.schema, input.value);

  return result.success
    ? {
        success: true,
        output: result.output,
        issues: [],
      }
    : {
        success: false,
        issues: result.issues.flatMap(flatten).map(toIssue),
      };
}

export function parse<TSchema extends Schema>(input: Input<TSchema>): InferOutput<TSchema> {
  const result = safeParse(input);

  if (result.success) {
    return result.output;
  }

  throw new Error(result.issues.map(format).join("\n"));
}

function flatten(issue: BaseIssue<unknown>): readonly BaseIssue<unknown>[] {
  return [issue, ...(issue.issues?.flatMap(flatten) ?? [])];
}

function toIssue(issue: BaseIssue<unknown>): ValidationIssue {
  return {
    path: path(issue),
    message: issue.message,
  };
}

function path(issue: BaseIssue<unknown>): string {
  return issue.path?.map(segment).filter(notEmpty).join(".") ?? "";
}

function segment(item: IssuePathItem): string {
  return item.key === null || item.key === undefined ? "" : stringify(item.key);
}

function notEmpty(value: string): boolean {
  return value.length > 0;
}

function stringify(value: unknown): string {
  return isStringable(value) ? String(value) : "";
}

function isStringable(value: unknown): value is boolean | bigint | number | string | symbol {
  return (
    typeof value === "boolean" ||
    typeof value === "bigint" ||
    typeof value === "number" ||
    typeof value === "string" ||
    typeof value === "symbol"
  );
}

function format(issue: ValidationIssue): string {
  return issue.path.length > 0 ? `${issue.path}: ${issue.message}` : issue.message;
}
