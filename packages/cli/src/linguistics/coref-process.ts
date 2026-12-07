import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createInterface, type Interface } from "node:readline";
import type { Writable } from "node:stream";

import { stableJsonLine } from "./json.js";

export const rawCorefSchemaVersion = "linguistics/coref/v0" as const;

export type RawCorefToolOptions = {
  readonly args: readonly string[];
  readonly command: string;
};

export type RawCorefDocumentInput = {
  readonly id: string;
  readonly text: string;
};

export type RawCorefMention = {
  readonly confidence?: number | undefined;
  readonly end: number;
  readonly start: number;
  readonly text: string;
};

export type RawCorefDiagnostic = {
  readonly code: string;
  readonly message: string;
  readonly severity: "error" | "info" | "warn";
};

export type RawCorefDocument = {
  readonly clusters: readonly (readonly RawCorefMention[])[];
  readonly diagnostics: readonly RawCorefDiagnostic[];
  readonly id: string;
  readonly text: string;
};

export type RawCorefBatch = {
  readonly diagnostics: readonly RawCorefDiagnostic[];
  readonly documents: readonly RawCorefDocument[];
  readonly requestId: string;
  readonly schemaVersion: typeof rawCorefSchemaVersion;
  readonly tool: Record<string, unknown>;
};

type RawCorefRequest = {
  readonly documents: readonly RawCorefDocumentInput[];
  readonly requestId: string;
};

export type RawCorefClient = {
  readonly analyze: (documents: readonly RawCorefDocumentInput[]) => Promise<RawCorefBatch>;
  readonly close: () => Promise<void>;
};

export function spawnRawCorefClient(options: RawCorefToolOptions): RawCorefClient {
  const child = spawn(options.command, options.args, {
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.resume();
  const lineReader = createInterface({
    crlfDelay: Infinity,
    input: child.stdout,
  });
  const lines = lineReader[Symbol.asyncIterator]();

  return {
    analyze: (documents) =>
      request({
        child,
        lines,
        request: requestFor(documents),
      }),
    close: () => close({ child, lineReader }),
  };
}

function requestFor(documents: readonly RawCorefDocumentInput[]): RawCorefRequest {
  return {
    documents,
    requestId: createHash("sha256").update(stableJsonLine(documents)).digest("hex"),
  };
}

async function request(input: {
  readonly child: ChildProcessWithoutNullStreams;
  readonly lines: AsyncIterator<string>;
  readonly request: RawCorefRequest;
}): Promise<RawCorefBatch> {
  await writeLine({
    line: stableJsonLine(input.request),
    stream: input.child.stdin,
  });

  const line = await nextLine(input.lines);
  const batch = rawCorefBatch(JSON.parse(line));

  if (batch.requestId !== input.request.requestId) {
    throw new Error(
      `Raw coref worker returned request ${batch.requestId}; expected ${input.request.requestId}.`,
    );
  }

  return batch;
}

async function writeLine(input: {
  readonly line: string;
  readonly stream: Writable;
}): Promise<void> {
  if (!input.stream.write(input.line)) {
    await once(input.stream, "drain");
  }
}

async function nextLine(lines: AsyncIterator<string>): Promise<string> {
  const result = await lines.next();

  if (result.done === true) {
    throw new Error("Raw coref worker closed stdout before returning JSON.");
  }

  return result.value;
}

async function close(input: {
  readonly child: ChildProcessWithoutNullStreams;
  readonly lineReader: Interface;
}): Promise<void> {
  input.child.stdin.end();
  input.lineReader.close();
  await once(input.child, "exit");
}

function rawCorefBatch(value: unknown): RawCorefBatch {
  if (!isRecord(value)) {
    throw new Error("Raw coref worker returned non-object JSON.");
  }

  if (value["schemaVersion"] !== rawCorefSchemaVersion) {
    throw new Error("Raw coref worker returned an unknown schemaVersion.");
  }

  if (typeof value["requestId"] !== "string") {
    throw new Error("Raw coref worker returned no requestId.");
  }

  if (!Array.isArray(value["documents"])) {
    throw new Error("Raw coref worker returned no documents array.");
  }

  return value as RawCorefBatch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
