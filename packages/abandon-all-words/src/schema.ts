import {
  boolean,
  integer,
  literal,
  minValue,
  nonEmpty,
  number,
  object,
  optional,
  parse,
  picklist,
  pipe,
  string,
  transform,
  union,
  type InferOutput,
} from "valibot";

export const probeModes = ["observe", "block"] as const;

const numericInput = pipe(
  union([string(), number()]),
  transform((value) => Number(value)),
  number(),
  integer(),
  minValue(0),
);

export const probeOptionsSchema = object({
  headed: optional(boolean(), false),
  mode: optional(picklist(probeModes), "observe"),
  out: optional(pipe(string(), nonEmpty()), "./e2i-out"),
  settle: optional(numericInput, 5_000),
  timeout: optional(numericInput, 20_000),
  url: pipe(string(), nonEmpty()),
});

export const probeEventKinds = ["console", "failed", "pageerror", "request", "response"] as const;

export const probeEventSchema = object({
  kind: picklist(probeEventKinds),
  t: number(),
  error: optional(string()),
  level: optional(string()),
  method: optional(string()),
  status: optional(number()),
  text: optional(string()),
  type: optional(string()),
  url: optional(string()),
});

export const navigationSchema = union([
  object({
    ok: literal(true),
    status: optional(number()),
  }),
  object({
    error: string(),
    ok: literal(false),
  }),
]);

export type NavigationResult = InferOutput<typeof navigationSchema>;
export type ProbeEvent = InferOutput<typeof probeEventSchema>;
export type ProbeMode = (typeof probeModes)[number];
export type ProbeOptions = InferOutput<typeof probeOptionsSchema>;

export function parseProbeOptions(input: unknown): ProbeOptions {
  return parse(probeOptionsSchema, input);
}

export function parseProbeEvent(input: unknown): ProbeEvent {
  return parse(probeEventSchema, input);
}
