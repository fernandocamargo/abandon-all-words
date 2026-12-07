import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import { sortBy } from "ramda";

import type { Diagnostic, Node } from "@aaw/prose-ast/v1/index";

import { stableJsonLine } from "./json.js";

export const deepGrammarSchemaVersion = "linguistics/deep-grammar/v0" as const;

export type DeepGrammarVerdict = "compliant" | "noncompliant" | "unknown";

export type DeepGrammarToolOptions = {
  readonly args: readonly string[];
  readonly command: string;
  readonly grammar: string;
  readonly timeoutMs?: number | undefined;
};

export type DeepGrammarSentenceInput = {
  readonly id: string;
  readonly text: string;
};

export type DeepGrammarBatch = {
  readonly diagnostics: readonly Diagnostic[];
  readonly requestId: string;
  readonly schemaVersion: typeof deepGrammarSchemaVersion;
  readonly sentences: readonly DeepGrammarSentence[];
  readonly tool: DeepGrammarToolReport;
};

export type DeepGrammarSentence = {
  readonly confidence: number;
  readonly diagnostics: readonly Diagnostic[];
  readonly id: string;
  readonly node: Node;
  readonly raw: DeepGrammarRawRun;
  readonly text: string;
  readonly verdict: DeepGrammarVerdict;
};

export type DeepGrammarToolReport = {
  readonly args: readonly string[];
  readonly backend: "erg-ace";
  readonly command: string;
  readonly grammar: string;
  readonly timeoutMs: number;
  readonly versions: {
    readonly ace: "0.9.34";
    readonly erg: "2018";
  };
};

export type DeepGrammarRawRun = {
  readonly exitCode: number | null;
  readonly parsed: boolean;
  readonly readings: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderrHash: string;
  readonly stderrSample: string;
  readonly stdoutHash: string;
  readonly stdoutSample: string;
  readonly timedOut: boolean;
};

type AceRun = {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderr: string;
  readonly stdout: string;
  readonly timedOut: boolean;
};

const defaultTimeoutMs = 15_000;
const flaggedConfidence = 0.5;
const fullConfidence = 1;

export async function analyzeWithErgAce(input: {
  readonly concurrency?: number | undefined;
  readonly sentences: readonly DeepGrammarSentenceInput[];
  readonly tool: DeepGrammarToolOptions;
}): Promise<DeepGrammarBatch> {
  const timeoutMs = input.tool.timeoutMs ?? defaultTimeoutMs;
  const tool = {
    args: input.tool.args,
    backend: "erg-ace" as const,
    command: input.tool.command,
    grammar: input.tool.grammar,
    timeoutMs,
    versions: {
      ace: "0.9.34" as const,
      erg: "2018" as const,
    },
  };
  const sentences = await mapLimit({
    concurrency: input.concurrency ?? 1,
    items: input.sentences.map((sentence, index) => ({ index, sentence })),
    task: async (item) => ({
      index: item.index,
      sentence: await analyzeSentence({
        sentence: item.sentence,
        tool,
      }),
    }),
  });

  return {
    diagnostics: [],
    requestId: requestIdFor(input.sentences),
    schemaVersion: deepGrammarSchemaVersion,
    sentences: sentences.map((item) => item.sentence),
    tool: reportTool(tool),
  };
}

function requestIdFor(sentences: readonly DeepGrammarSentenceInput[]): string {
  return createHash("sha256").update(stableJsonLine(sentences)).digest("hex");
}

function reportTool(tool: DeepGrammarToolReport): DeepGrammarToolReport {
  return {
    ...tool,
    args: tool.args.map(redactLocalPath),
    command: redactLocalPath(tool.command),
    grammar: redactLocalPath(tool.grammar),
  };
}

function redactLocalPath(value: string): string {
  return value.replaceAll(process.cwd(), "<workspace>");
}

async function analyzeSentence(input: {
  readonly sentence: DeepGrammarSentenceInput;
  readonly tool: DeepGrammarToolReport;
}): Promise<DeepGrammarSentence> {
  const run = await runAce({
    sentence: input.sentence,
    tool: input.tool,
  });
  const raw = rawRun(run);
  const verdict = raw.parsed ? "compliant" : "unknown";
  const diagnostics = diagnosticsFor({
    raw,
    sentence: input.sentence,
    verdict,
  });
  const confidence = diagnostics.length === 0 ? fullConfidence : flaggedConfidence;

  return {
    confidence,
    diagnostics,
    id: input.sentence.id,
    node: sentenceNode({
      confidence,
      diagnostics,
      sentence: input.sentence,
      verdict,
    }),
    raw,
    text: input.sentence.text,
    verdict,
  };
}

function runAce(input: {
  readonly sentence: DeepGrammarSentenceInput;
  readonly tool: DeepGrammarToolReport;
}): Promise<AceRun> {
  const child = spawn(input.tool.command, [...input.tool.args, "-g", input.tool.grammar, "-1Tf"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stdout = collect(child.stdout);
  const stderr = collect(child.stderr);

  child.stdin.end(`${input.sentence.text}\n`);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, input.tool.timeoutMs);

    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (exitCode, signal) => {
      clearTimeout(timer);
      void Promise.all([stdout, stderr]).then(([stdoutText, stderrText]) => {
        resolve({
          exitCode,
          signal,
          stderr: stderrText,
          stdout: stdoutText,
          timedOut: signal === "SIGKILL",
        });
      }, reject);
    });
  });
}

async function collect(stream: Readable): Promise<string> {
  stream.setEncoding("utf8");

  return collectChunks(stream[Symbol.asyncIterator]());
}

async function collectChunks(
  chunks: AsyncIterator<unknown>,
  collected: string = "",
): Promise<string> {
  const next = await chunks.next();

  return next.done === true
    ? collected
    : collectChunks(chunks, `${collected}${String(next.value)}`);
}

function rawRun(run: AceRun): DeepGrammarRawRun {
  const combined = `${run.stderr}\n${run.stdout}`;
  const readings = readingCount(combined);
  const parsed = readings === null ? /(?:^|\n)RELS:\s*</u.test(run.stdout) : readings > 0;

  return {
    exitCode: run.exitCode,
    parsed,
    readings,
    signal: run.signal,
    stderrHash: sha256(run.stderr),
    stderrSample: sample(run.stderr),
    stdoutHash: sha256(run.stdout),
    stdoutSample: sample(run.stdout),
    timedOut: run.timedOut,
  };
}

function readingCount(text: string): number | null {
  const match = /NOTE:\s+(\d+)\s+readings/u.exec(text);
  const value = match?.[1];

  return value === undefined ? null : Number.parseInt(value, 10);
}

function diagnosticsFor(input: {
  readonly raw: DeepGrammarRawRun;
  readonly sentence: DeepGrammarSentenceInput;
  readonly verdict: DeepGrammarVerdict;
}): readonly Diagnostic[] {
  if (input.raw.timedOut) {
    return [
      diagnostic({
        code: "deep-grammar.timeout",
        message: `ACE timed out before returning a grammaticality verdict for "${input.sentence.text}".`,
        severity: "warn",
      }),
    ];
  }

  if (input.verdict === "unknown") {
    return [
      diagnostic({
        code: "deep-grammar.unknown",
        message:
          "ACE did not return a parse; the sentence is flagged unknown rather than asserted noncompliant.",
        severity: "warn",
      }),
    ];
  }

  return [];
}

function sentenceNode(input: {
  readonly confidence: number;
  readonly diagnostics: readonly Diagnostic[];
  readonly sentence: DeepGrammarSentenceInput;
  readonly verdict: DeepGrammarVerdict;
}): Node {
  return {
    id: input.sentence.id,
    kind: "Sentence",
    text: input.sentence.text,
    span: {
      start: 0,
      end: input.sentence.text.length,
    },
    attrs: {
      grammaticality: input.verdict,
    },
    edges: [],
    diagnostics: input.diagnostics,
    confidence: input.confidence,
    provenance: "deep-grammar",
  };
}

function diagnostic(input: {
  readonly code: string;
  readonly message: string;
  readonly severity: "info" | "warn" | "error";
}): Diagnostic {
  return {
    code: input.code,
    message: input.message,
    severity: input.severity,
  };
}

async function mapLimit<T, U extends { readonly index: number }>(input: {
  readonly concurrency: number;
  readonly items: readonly T[];
  readonly task: (item: T) => Promise<U>;
}): Promise<readonly U[]> {
  const size = Math.max(1, Math.min(input.concurrency, input.items.length || 1));
  const workers = Array.from({ length: size }, (_, offset) =>
    worker({
      items: input.items.filter((_, index) => index % size === offset),
      task: input.task,
    }),
  );
  const results = await Promise.all(workers);

  return sortBy((item) => item.index, results.flat());
}

async function worker<T, U>(input: {
  readonly items: readonly T[];
  readonly task: (item: T) => Promise<U>;
}): Promise<readonly U[]> {
  const [head, ...tail] = input.items;

  if (head === undefined) {
    return [];
  }

  return [
    await input.task(head),
    ...(await worker({
      items: tail,
      task: input.task,
    })),
  ];
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function sample(text: string): string {
  return text.replace(/\s+/gu, " ").trim().slice(0, 500);
}
