#!/usr/bin/env node
import { Command, CommanderError } from "commander";
import { pathToFileURL } from "node:url";

import { runProbe, type ProbeSummary } from "./probe.js";
import { parseProbeOptions, probeModes } from "./schema.js";

export type CliIo = {
  readonly stderr: Pick<NodeJS.WriteStream, "write">;
  readonly stdout: Pick<NodeJS.WriteStream, "write">;
};

export type CliMainInput = {
  readonly allowLegacyProbeOptions?: boolean;
  readonly argv?: readonly string[];
  readonly io?: CliIo;
  readonly programName?: string;
};

type ProbeCommandOptions = {
  readonly headed?: boolean | undefined;
  readonly mode?: string | undefined;
  readonly out?: string | undefined;
  readonly settle?: string | undefined;
  readonly timeout?: string | undefined;
  readonly url?: string | undefined;
};

export async function main(input: CliMainInput = {}): Promise<number> {
  const io = input.io ?? { stderr: process.stderr, stdout: process.stdout };

  try {
    await createProgram({ io, programName: input.programName ?? "abandon-all-words" }).parseAsync(
      normalizeArgv({
        allowLegacyProbeOptions: input.allowLegacyProbeOptions,
        argv: input.argv ?? process.argv.slice(2),
      }),
      { from: "user" },
    );

    return 0;
  } catch (error: unknown) {
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    io.stderr.write(`${messageFor(error)}\n`);

    return 1;
  }
}

export function normalizeArgv(input: {
  readonly allowLegacyProbeOptions?: boolean | undefined;
  readonly argv: readonly string[];
}): readonly string[] {
  const [first] = input.argv;

  return input.allowLegacyProbeOptions === true && first?.startsWith("--") === true
    ? ["probe", ...input.argv]
    : input.argv;
}

function createProgram(input: { readonly io: CliIo; readonly programName: string }): Command {
  const program = new Command(input.programName);

  program.exitOverride();
  program.showHelpAfterError();
  program.configureOutput({
    writeErr: (chunk) => {
      input.io.stderr.write(chunk);
    },
    writeOut: (chunk) => {
      input.io.stdout.write(chunk);
    },
  });

  program
    .description("AAW command surface. Only the provisional probe command is available in T1.")
    .version("0.0.0");

  program
    .command("probe")
    .description("Run the provisional e2i network/render probe.")
    .requiredOption("--url <url>", "URL to load")
    .option("--out <dir>", "output directory", "./e2i-out")
    .option("--timeout <ms>", "navigation timeout in milliseconds", "20000")
    .option("--settle <ms>", "post-load settle wait in milliseconds", "5000")
    .option("--headed", "run the browser headed", false)
    .option("--mode <mode>", `network handling mode (${probeModes.join("|")})`, "observe")
    .action(async (options: ProbeCommandOptions) => {
      const probeOptions = parseProbeOptions(options);

      input.io.stdout.write(`probing ${probeOptions.url} ...\n`);

      const summary = await runProbe(probeOptions);

      printProbeSummary({ io: input.io, summary });
    });

  return program;
}

function printProbeSummary(input: { readonly io: CliIo; readonly summary: ProbeSummary }): void {
  input.io.stdout.write(`\n${JSON.stringify(input.summary, null, 2)}\n`);
  input.io.stdout.write(`\nnetwork log -> ${input.summary.artifacts.networkLog}\n`);
  input.io.stdout.write(`screenshot -> ${input.summary.artifacts.screenshot}\n`);
  input.io.stdout.write(`summary -> ${input.summary.artifacts.summary}\n`);
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
