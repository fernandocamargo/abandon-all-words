#!/usr/bin/env node
import { Command, CommanderError, InvalidArgumentError } from "commander";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { evaluateA1Gold, type A1EvaluationOptions } from "./linguistics/a1-evaluate.js";
import {
  evaluateA15CorefGold,
  type A15CorefEvaluationOptions,
} from "./linguistics/a15-coref-evaluate.js";
import { evaluateA2Gold, type A2EvaluationOptions } from "./linguistics/a2-evaluate.js";
import { analyzeMarkdownSpecs, type RawLinguisticsOptions } from "./linguistics/raw.js";
import { parseMarkdownSpecs, type ParseOptions } from "./parse.js";

export type CliIo = {
  readonly stderr: Pick<NodeJS.WriteStream, "write">;
  readonly stdout: Pick<NodeJS.WriteStream, "write">;
};

type ParseCommandOptions = {
  readonly concurrency?: number | undefined;
  readonly out: string;
};

type LinguisticsCommandOptions = ParseCommandOptions & {
  readonly queueLimit?: number | undefined;
  readonly toolArg: readonly string[];
  readonly toolCommand?: string | undefined;
};

type A1EvaluateCommandOptions = {
  readonly concurrency?: number | undefined;
  readonly normalizerCache?: string | undefined;
  readonly out: string;
  readonly queueLimit?: number | undefined;
  readonly toolArg: readonly string[];
  readonly toolCommand?: string | undefined;
};

type A2EvaluateCommandOptions = {
  readonly aceArg: readonly string[];
  readonly aceCommand?: string | undefined;
  readonly concurrency?: number | undefined;
  readonly erg?: string | undefined;
  readonly out: string;
  readonly timeoutMs?: number | undefined;
};

type A15CorefEvaluateCommandOptions = {
  readonly backend: readonly string[];
  readonly confidenceThreshold?: number | undefined;
  readonly out: string;
  readonly toolArg: readonly string[];
  readonly toolCommand?: string | undefined;
};

export async function main(
  argv: readonly string[] = process.argv.slice(2),
  io: CliIo = { stderr: process.stderr, stdout: process.stdout },
): Promise<number> {
  try {
    await run(argv, io);

    return 0;
  } catch (error: unknown) {
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    io.stderr.write(`${messageFor(error)}\n`);

    return 1;
  }
}

export async function run(argv: readonly string[], io: CliIo): Promise<void> {
  await createProgram(io).parseAsync(argv, { from: "user" });
}

function createProgram(io: CliIo): Command {
  const program = new Command("prose-ast");

  program.exitOverride();
  program.showHelpAfterError();
  program.configureOutput({
    writeErr: (chunk) => {
      io.stderr.write(chunk);
    },
    writeOut: (chunk) => {
      io.stdout.write(chunk);
    },
  });

  program
    .command("parse")
    .argument("<specs-dir-or-file>")
    .requiredOption("--out <dir>", "output directory")
    .option("--concurrency <n>", "number of parse jobs to run in parallel", parseConcurrency)
    .action(async (inputPath: string, options: ParseCommandOptions) => {
      const outputs = await parseMarkdownSpecs(parseOptions({ inputPath, options }));

      io.stdout.write(`wrote ${String(outputs.length)} prose-ast/v1 document(s)\n`);
    });

  program
    .command("linguistics")
    .description("write raw linguistics tool JSON for Markdown specs")
    .argument("<specs-dir-or-file>")
    .requiredOption("--out <dir>", "output directory")
    .option("--concurrency <n>", "number of worker_threads to run", parseConcurrency)
    .option("--queue-limit <n>", "maximum queued documents per worker", parsePositiveInteger)
    .option("--tool-command <command>", "raw linguistics worker command")
    .option(
      "--tool-arg <arg>",
      "argument for the raw linguistics worker command",
      collectOption,
      [],
    )
    .action(async (inputPath: string, options: LinguisticsCommandOptions) => {
      const outputs = await analyzeMarkdownSpecs(linguisticsOptions({ inputPath, options }));

      io.stdout.write(`wrote ${String(outputs.length)} linguistics/raw document(s)\n`);
    });

  program
    .command("evaluate-a1")
    .description("run raw linguistics fusion against the ratified A1 gold")
    .argument("<gold-dir>")
    .requiredOption("--out <file>", "evaluation summary JSON file")
    .option("--concurrency <n>", "number of worker_threads to run", parseConcurrency)
    .option(
      "--normalizer-cache <file>",
      "frozen spec-register normalizer cache; defaults to ../normalizer/spec-register.normalizations.json beside the gold dir",
    )
    .option("--queue-limit <n>", "maximum queued documents per worker", parsePositiveInteger)
    .option("--tool-command <command>", "raw linguistics worker command")
    .option(
      "--tool-arg <arg>",
      "argument for the raw linguistics worker command",
      collectOption,
      [],
    )
    .action(async (goldDir: string, options: A1EvaluateCommandOptions) => {
      const report = await evaluateA1Gold(a1EvaluationOptions({ goldDir, options }));

      io.stdout.write(
        `evaluated ${String(report.sentences.length)} A1 sentence(s); confident-wrong tokens: ${String(report.totals.confidentWrongTokens)}\n`,
      );
    });

  program
    .command("evaluate-a1-coref")
    .description("run coreference enrichment against the ratified A1.5 coref gold")
    .argument("<gold-file>")
    .requiredOption("--out <file>", "evaluation summary JSON file")
    .option("--backend <name>", "coref backend to evaluate", collectOption, [])
    .option(
      "--confidence-threshold <n>",
      "minimum link confidence counted as confident",
      parseUnitInterval,
    )
    .option("--tool-command <command>", "raw coref worker command")
    .option("--tool-arg <arg>", "argument for the raw coref worker command", collectOption, [])
    .action(async (goldFile: string, options: A15CorefEvaluateCommandOptions) => {
      const report = await evaluateA15CorefGold(a15CorefEvaluationOptions({ goldFile, options }));

      io.stdout.write(
        `evaluated ${String(report.goldSummary.documents)} A1.5 coref document(s); engines: ${report.engines.map((engine) => `${engine.backend}=${engine.metrics.conll.f1.toFixed(4)}`).join(", ")}\n`,
      );
    });

  program
    .command("evaluate-a2")
    .description("run the ERG/ACE grammaticality verdict against the ratified A2 gold")
    .argument("<gold-file>")
    .requiredOption("--out <file>", "evaluation summary JSON file")
    .option("--ace-command <command>", "ACE binary command")
    .option(
      "--ace-arg <arg>",
      "argument prepended before ACE's -g/-1Tf arguments",
      collectOption,
      [],
    )
    .option("--concurrency <n>", "number of ACE processes to run", parseConcurrency)
    .option("--erg <file>", "ERG compiled grammar image")
    .option("--timeout-ms <n>", "per-sentence ACE timeout in milliseconds", parsePositiveInteger)
    .action(async (goldFile: string, options: A2EvaluateCommandOptions) => {
      const report = await evaluateA2Gold(a2EvaluationOptions({ goldFile, options }));

      io.stdout.write(
        `evaluated ${String(report.totals.sentences)} A2 sentence(s); confident-wrong: ${String(report.totals.confidentWrong)}; unknown: ${String(report.totals.unknown)}\n`,
      );
    });

  return program;
}

function parseOptions(input: {
  readonly inputPath: string;
  readonly options: ParseCommandOptions;
}): ParseOptions {
  return {
    ...(input.options.concurrency === undefined ? {} : { concurrency: input.options.concurrency }),
    inputPath: input.inputPath,
    outDir: input.options.out,
  };
}

function parseConcurrency(value: string): number {
  return parsePositiveInteger(value);
}

function parsePositiveInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new InvalidArgumentError(`Invalid positive integer value "${value}".`);
  }

  return parsed;
}

function parseUnitInterval(value: string): number {
  const parsed = Number.parseFloat(value);

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new InvalidArgumentError(`Invalid unit interval value "${value}".`);
  }

  return parsed;
}

function linguisticsOptions(input: {
  readonly inputPath: string;
  readonly options: LinguisticsCommandOptions;
}): RawLinguisticsOptions {
  return {
    ...(input.options.concurrency === undefined ? {} : { concurrency: input.options.concurrency }),
    ...(input.options.queueLimit === undefined ? {} : { queueLimit: input.options.queueLimit }),
    ...(input.options.toolCommand === undefined
      ? {}
      : {
          tool: {
            args: input.options.toolArg,
            command: input.options.toolCommand,
          },
        }),
    inputPath: input.inputPath,
    outDir: input.options.out,
  };
}

function a1EvaluationOptions(input: {
  readonly goldDir: string;
  readonly options: A1EvaluateCommandOptions;
}): A1EvaluationOptions {
  return {
    ...(input.options.concurrency === undefined ? {} : { concurrency: input.options.concurrency }),
    goldDir: input.goldDir,
    ...(input.options.normalizerCache === undefined
      ? {}
      : { normalizerCache: input.options.normalizerCache }),
    outFile: input.options.out,
    ...(input.options.queueLimit === undefined ? {} : { queueLimit: input.options.queueLimit }),
    ...(input.options.toolCommand === undefined
      ? {}
      : {
          tool: {
            args: input.options.toolArg,
            command: input.options.toolCommand,
          },
        }),
  };
}

function a2EvaluationOptions(input: {
  readonly goldFile: string;
  readonly options: A2EvaluateCommandOptions;
}): A2EvaluationOptions {
  return {
    ...(input.options.concurrency === undefined ? {} : { concurrency: input.options.concurrency }),
    goldFile: input.goldFile,
    outFile: input.options.out,
    tool: {
      args: input.options.aceArg,
      command: input.options.aceCommand ?? process.env["AAW_ACE_COMMAND"] ?? "ace",
      grammar: input.options.erg ?? process.env["AAW_ERG_GRAMMAR"] ?? "",
      ...(input.options.timeoutMs === undefined ? {} : { timeoutMs: input.options.timeoutMs }),
    },
  };
}

function a15CorefEvaluationOptions(input: {
  readonly goldFile: string;
  readonly options: A15CorefEvaluateCommandOptions;
}): A15CorefEvaluationOptions {
  return {
    ...(input.options.backend.length === 0 ? {} : { backends: input.options.backend }),
    ...(input.options.confidenceThreshold === undefined
      ? {}
      : { confidenceThreshold: input.options.confidenceThreshold }),
    goldFile: input.goldFile,
    outFile: input.options.out,
    ...(input.options.toolCommand === undefined
      ? {}
      : {
          tool: {
            args: input.options.toolArg,
            command: input.options.toolCommand,
          },
        }),
  };
}

function collectOption(value: string, previous: readonly string[]): readonly string[] {
  return [...previous, value];
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isDirectEntrypoint(): boolean {
  const [, entrypoint] = process.argv;

  return entrypoint !== undefined && import.meta.url === entrypointUrl(entrypoint);
}

function entrypointUrl(path: string): string {
  try {
    return pathToFileURL(realpathSync(path)).href;
  } catch {
    return pathToFileURL(path).href;
  }
}

if (isDirectEntrypoint()) {
  void main().then((code) => {
    if (code !== 0) {
      process.exit(code);
    }
  });
}
