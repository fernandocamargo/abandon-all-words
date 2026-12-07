import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { SourceDocument } from "@aaw/core/source/types";
import { v1 } from "@aaw/prose-ast";

import { markdownFilesFor, outputFilePath } from "./files.js";
import { runDocumentShards } from "./shards.js";

export type ParseOptions = {
  readonly concurrency?: number | undefined;
  readonly inputPath: string;
  readonly outDir: string;
};

export type ParseOutput = {
  readonly outputPath: string;
  readonly sourcePath: string;
};

type MarkdownJob = {
  readonly filePath: string;
  readonly outDir: string;
  readonly inputRoot: string;
  readonly sourcePath: string;
};

export async function parseMarkdownSpecs(input: ParseOptions): Promise<readonly ParseOutput[]> {
  const files = await markdownFilesFor(input.inputPath);
  const jobs = files.map((file) => ({
    filePath: file.filePath,
    inputRoot: file.inputRoot,
    outDir: resolve(input.outDir),
    sourcePath: file.sourcePath,
  }));

  return runDocumentShards({
    concurrency: input.concurrency ?? 1,
    items: jobs,
    run: parseMarkdownJob,
  });
}

async function parseMarkdownJob(job: MarkdownJob): Promise<ParseOutput> {
  const document: SourceDocument = {
    path: job.sourcePath,
    content: await readFile(job.filePath, "utf8"),
  };
  const ast = v1.fromMarkdownDocument(document);
  const outputPath = outputFilePath({
    filePath: job.filePath,
    inputRoot: job.inputRoot,
    outDir: job.outDir,
    suffix: ".prose-ast.json",
  });

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(ast, null, 2)}\n`);

  return {
    outputPath,
    sourcePath: job.sourcePath,
  };
}
