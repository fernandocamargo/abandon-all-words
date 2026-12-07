import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { markdownFilesFor, outputFilePath } from "../files.js";
import { stableJson } from "./json.js";
import { runRawLinguisticsPool } from "./pool.js";
import { defaultRawLinguisticsTool } from "./tool.js";
import type { RawLinguisticsDocumentOutput, RawLinguisticsToolOptions } from "./types.js";

export type RawLinguisticsOptions = {
  readonly concurrency?: number | undefined;
  readonly inputPath: string;
  readonly outDir: string;
  readonly queueLimit?: number | undefined;
  readonly tool?: RawLinguisticsToolOptions | undefined;
};

const defaultQueueLimit = 1_024;

export async function analyzeMarkdownSpecs(
  input: RawLinguisticsOptions,
): Promise<readonly RawLinguisticsDocumentOutput[]> {
  const files = await markdownFilesFor(input.inputPath);
  const jobs = await Promise.all(
    files.map(async (file) => ({
      content: await readFile(file.filePath, "utf8"),
      sourcePath: file.sourcePath,
    })),
  );
  const outputs = await runRawLinguisticsPool({
    concurrency: input.concurrency ?? 1,
    jobs,
    queueLimit: input.queueLimit ?? defaultQueueLimit,
    tool: input.tool ?? defaultRawLinguisticsTool(import.meta.url),
  });
  const indexedFiles = outputs.map((output) => files[output.index]);

  await Promise.all(
    outputs.map(async (output, index) => {
      const file = indexedFiles[index];

      if (file === undefined) {
        throw new Error(`Missing source file for raw linguistics output ${String(index)}.`);
      }

      const outputPath = outputFilePath({
        filePath: file.filePath,
        inputRoot: file.inputRoot,
        outDir: resolve(input.outDir),
        suffix: ".linguistics.raw.json",
      });

      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, stableJson(output.output));
    }),
  );

  return outputs.map((output, index) => {
    const file = indexedFiles[index];

    if (file === undefined) {
      throw new Error(`Missing source file for raw linguistics result ${String(index)}.`);
    }

    return {
      document: output.output,
      outputPath: outputFilePath({
        filePath: file.filePath,
        inputRoot: file.inputRoot,
        outDir: resolve(input.outDir),
        suffix: ".linguistics.raw.json",
      }),
      sourcePath: file.sourcePath,
    };
  });
}
