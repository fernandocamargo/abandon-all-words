import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";
import type { Interface } from "node:readline";
import type { Writable } from "node:stream";

import { stableJsonLine } from "./json.js";
import type {
  RawLinguisticsBatch,
  RawLinguisticsRequest,
  RawLinguisticsSentenceInput,
  RawLinguisticsToolOptions,
} from "./types.js";
import { rawToolSchemaVersion } from "./types.js";

export type RawLinguisticsClient = {
  readonly analyze: (
    sentences: readonly RawLinguisticsSentenceInput[],
  ) => Promise<RawLinguisticsBatch>;
  readonly close: () => Promise<void>;
};

export function spawnRawLinguisticsClient(
  options: RawLinguisticsToolOptions,
): RawLinguisticsClient {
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
    analyze: (sentences) =>
      request({
        child,
        lines,
        request: requestFor(sentences),
      }),
    close: () => close({ child, lineReader }),
  };
}

function requestFor(sentences: readonly RawLinguisticsSentenceInput[]): RawLinguisticsRequest {
  return {
    requestId: createHash("sha256").update(stableJsonLine(sentences)).digest("hex"),
    sentences,
  };
}

async function request(input: {
  readonly child: ChildProcessWithoutNullStreams;
  readonly lines: AsyncIterator<string>;
  readonly request: RawLinguisticsRequest;
}): Promise<RawLinguisticsBatch> {
  await writeLine({
    line: stableJsonLine(input.request),
    stream: input.child.stdin,
  });

  const line = await nextLine(input.lines);
  const parsed = JSON.parse(line);
  const batch = rawBatch(parsed);

  if (batch.requestId !== input.request.requestId) {
    throw new Error(
      `Raw linguistics worker returned request ${batch.requestId}; expected ${input.request.requestId}.`,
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
    throw new Error("Raw linguistics worker closed stdout before returning JSON.");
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

function rawBatch(value: unknown): RawLinguisticsBatch {
  if (!isRecord(value)) {
    throw new Error("Raw linguistics worker returned non-object JSON.");
  }

  if (value["schemaVersion"] !== rawToolSchemaVersion) {
    throw new Error("Raw linguistics worker returned an unknown schemaVersion.");
  }

  if (typeof value["requestId"] !== "string") {
    throw new Error("Raw linguistics worker returned no requestId.");
  }

  if (!Array.isArray(value["sentences"])) {
    throw new Error("Raw linguistics worker returned no sentences array.");
  }

  return value as RawLinguisticsBatch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
