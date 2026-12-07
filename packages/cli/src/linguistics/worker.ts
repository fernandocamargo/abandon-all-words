import { parentPort, workerData } from "node:worker_threads";

import { rawDocument, sentenceInputs } from "./documents.js";
import { spawnRawLinguisticsClient } from "./process.js";
import type { RawLinguisticsToolOptions } from "./types.js";
import type { IndexedRawLinguisticsJob, IndexedRawLinguisticsOutput } from "./worker-types.js";

type WorkerInput = {
  readonly jobs: readonly IndexedRawLinguisticsJob[];
  readonly tool: RawLinguisticsToolOptions;
};

type WorkerMessage =
  | {
      readonly ok: true;
      readonly outputs: readonly IndexedRawLinguisticsOutput[];
    }
  | {
      readonly message: string;
      readonly ok: false;
    };

const port = parentPort;

if (port === null) {
  throw new Error("Raw linguistics worker_thread requires a parentPort.");
}

void runWorker(workerInput(workerData)).then(
  (outputs) => {
    port.postMessage({
      ok: true,
      outputs,
    } satisfies WorkerMessage);
  },
  (error: unknown) => {
    port.postMessage({
      message: error instanceof Error ? error.message : String(error),
      ok: false,
    } satisfies WorkerMessage);
  },
);

async function runWorker(input: WorkerInput): Promise<readonly IndexedRawLinguisticsOutput[]> {
  const client = spawnRawLinguisticsClient(input.tool);

  try {
    return await runJobs({
      client,
      jobs: input.jobs,
    });
  } finally {
    await client.close();
  }
}

async function runJobs(input: {
  readonly client: ReturnType<typeof spawnRawLinguisticsClient>;
  readonly jobs: readonly IndexedRawLinguisticsJob[];
}): Promise<readonly IndexedRawLinguisticsOutput[]> {
  const [head, ...tail] = input.jobs;

  if (head === undefined) {
    return [];
  }

  const raw = await input.client.analyze(sentenceInputs(head.job));
  const output = {
    index: head.index,
    output: rawDocument({
      job: head.job,
      raw,
    }),
  };
  const rest = await runJobs({
    client: input.client,
    jobs: tail,
  });

  return [output, ...rest];
}

function workerInput(value: unknown): WorkerInput {
  if (!isRecord(value) || !Array.isArray(value["jobs"]) || !isTool(value["tool"])) {
    throw new Error("Invalid raw linguistics workerData.");
  }

  return {
    jobs: value["jobs"] as readonly IndexedRawLinguisticsJob[],
    tool: value["tool"],
  };
}

function isTool(value: unknown): value is RawLinguisticsToolOptions {
  return (
    isRecord(value) &&
    typeof value["command"] === "string" &&
    Array.isArray(value["args"]) &&
    value["args"].every((item) => typeof item === "string")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
