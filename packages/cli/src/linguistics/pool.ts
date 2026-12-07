import { Worker } from "node:worker_threads";
import { sortBy } from "ramda";

import type { RawLinguisticsDocumentJob, RawLinguisticsToolOptions } from "./types.js";
import type { IndexedRawLinguisticsJob, IndexedRawLinguisticsOutput } from "./worker-types.js";

type PoolInput = {
  readonly concurrency: number;
  readonly jobs: readonly RawLinguisticsDocumentJob[];
  readonly queueLimit: number;
  readonly tool: RawLinguisticsToolOptions;
};

type WorkerSuccess = {
  readonly ok: true;
  readonly outputs: readonly IndexedRawLinguisticsOutput[];
};

type WorkerFailure = {
  readonly message: string;
  readonly ok: false;
};

type WorkerMessage = WorkerSuccess | WorkerFailure;

const workerUrl = new URL("./worker.js", import.meta.url);

export async function runRawLinguisticsPool(
  input: PoolInput,
): Promise<readonly IndexedRawLinguisticsOutput[]> {
  assertQueueWithinLimit(input);

  const indexed = input.jobs.map((job, index) => ({ index, job }));
  const shards = shardItems({
    concurrency: input.concurrency,
    items: indexed,
  });
  const results = await Promise.all(
    shards.map((jobs) =>
      runWorker({
        jobs,
        tool: input.tool,
      }),
    ),
  );

  return sortBy((result) => result.index, results.flat());
}

function assertQueueWithinLimit(input: PoolInput): void {
  const capacity = Math.max(1, input.concurrency) * input.queueLimit;

  if (input.jobs.length > capacity) {
    throw new Error(
      `Raw linguistics queue has ${String(input.jobs.length)} jobs; bounded capacity is ${String(capacity)}.`,
    );
  }
}

function runWorker(input: {
  readonly jobs: readonly IndexedRawLinguisticsJob[];
  readonly tool: RawLinguisticsToolOptions;
}): Promise<readonly IndexedRawLinguisticsOutput[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerUrl, {
      workerData: input,
    });

    worker.once("message", (message: unknown) => {
      const result = workerMessage(message);

      if (result.ok) {
        resolve(result.outputs);
        return;
      }

      reject(new Error(result.message));
    });
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) {
        reject(new Error(`Raw linguistics worker_thread exited with code ${String(code)}.`));
      }
    });
  });
}

function workerMessage(value: unknown): WorkerMessage {
  if (!isRecord(value) || typeof value["ok"] !== "boolean") {
    throw new Error("Raw linguistics worker_thread sent an invalid message.");
  }

  if (!value["ok"]) {
    return {
      message: typeof value["message"] === "string" ? value["message"] : "unknown worker error",
      ok: false,
    };
  }

  if (!Array.isArray(value["outputs"])) {
    throw new Error("Raw linguistics worker_thread sent no outputs.");
  }

  return {
    ok: true,
    outputs: value["outputs"] as readonly IndexedRawLinguisticsOutput[],
  };
}

function shardItems(input: {
  readonly concurrency: number;
  readonly items: readonly IndexedRawLinguisticsJob[];
}): readonly (readonly IndexedRawLinguisticsJob[])[] {
  const size = Math.max(1, Math.min(input.concurrency, input.items.length || 1));
  const empty: readonly (readonly IndexedRawLinguisticsJob[])[] = Array.from(
    { length: size },
    () => [],
  );

  return input.items
    .reduce<
      readonly (readonly IndexedRawLinguisticsJob[])[]
    >((shards, item, index) => shards.map((shard, shardIndex) => (shardIndex === index % size ? [...shard, item] : shard)), empty)
    .filter((shard) => shard.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
