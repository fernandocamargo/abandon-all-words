import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { Node } from "@aaw/prose-ast/v1/index";

import {
  analyzeWithErgAce,
  type DeepGrammarBatch,
  type DeepGrammarSentence,
  type DeepGrammarToolOptions,
  type DeepGrammarVerdict,
} from "./deep-grammar.js";
import { stableJson } from "./json.js";

export type A2EvaluationOptions = {
  readonly concurrency?: number | undefined;
  readonly goldFile: string;
  readonly outFile: string;
  readonly tool?: DeepGrammarToolOptions | undefined;
};

export type A2EvaluationReport = {
  readonly schemaVersion: "aaw/a2-grammaticality-evaluation/v0";
  readonly goldFile: string;
  readonly sentences: readonly A2SentenceReport[];
  readonly totals: A2Counts;
  readonly tool: DeepGrammarBatch["tool"];
};

export type A2Counts = {
  readonly accuracy: number;
  readonly compliantGold: number;
  readonly confidentWrong: number;
  readonly exactMatches: number;
  readonly noncompliantGold: number;
  readonly sentences: number;
  readonly unknown: number;
  readonly unknownRate: number;
};

export type A2SentenceReport = A2Counts & {
  readonly actual: DeepGrammarVerdict;
  readonly colaSource: string;
  readonly colaSplit: string;
  readonly confidence: number;
  readonly diagnosticCodes: readonly string[];
  readonly engineActual: DeepGrammarVerdict;
  readonly expected: DeepGrammarVerdict;
  readonly id: string;
  readonly node: Node;
  readonly text: string;
};

type A2Gold = {
  readonly sentences: readonly A2GoldSentence[];
};

type A2GoldSentence = {
  readonly colaSource: string;
  readonly colaSplit: string;
  readonly grammaticality: "compliant" | "noncompliant";
  readonly id: string;
  readonly text: string;
};

type EvaluatedSentence = {
  readonly report: A2SentenceReport;
};

const defaultConcurrency = 1;

export async function evaluateA2Gold(input: A2EvaluationOptions): Promise<A2EvaluationReport> {
  const goldFile = resolve(input.goldFile);
  const gold = await readGold(goldFile);
  const batch = await analyzeWithErgAce({
    concurrency: input.concurrency ?? defaultConcurrency,
    sentences: gold.sentences.map((sentence) => ({
      id: sentence.id,
      text: sentence.text,
    })),
    tool: input.tool ?? defaultErgAceTool(),
  });
  const evaluated = gold.sentences.map((sentence, index) =>
    evaluateSentence({
      gold: sentence,
      sentence: sentenceAt({
        batch,
        index,
      }),
    }),
  );
  const report = {
    schemaVersion: "aaw/a2-grammaticality-evaluation/v0" as const,
    goldFile: input.goldFile,
    sentences: evaluated.map((sentence) => sentence.report),
    totals: sumCounts(evaluated),
    tool: batch.tool,
  };
  const outFile = resolve(input.outFile);

  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, stableJson(report));

  return report;
}

function defaultErgAceTool(): DeepGrammarToolOptions {
  const command = process.env["AAW_ACE_COMMAND"] ?? "ace";
  const grammar = process.env["AAW_ERG_GRAMMAR"];

  if (grammar === undefined || grammar.length === 0) {
    throw new Error("A2 evaluation requires --erg <file> or AAW_ERG_GRAMMAR.");
  }

  return {
    args: [],
    command,
    grammar,
  };
}

async function readGold(path: string): Promise<A2Gold> {
  const parsed = JSON.parse(await readFile(path, "utf8"));

  if (!isRecord(parsed) || !Array.isArray(parsed["sentences"])) {
    throw new Error("A2 gold file must contain a sentences array.");
  }

  return {
    sentences: parsed["sentences"].map(goldSentence),
  };
}

function goldSentence(value: unknown): A2GoldSentence {
  if (!isRecord(value)) {
    throw new Error("A2 gold sentence must be an object.");
  }

  const { grammaticality } = value;

  if (grammaticality !== "compliant" && grammaticality !== "noncompliant") {
    throw new Error("A2 gold sentence grammaticality must be compliant or noncompliant.");
  }

  return {
    colaSource: stringField({ key: "colaSource", value }),
    colaSplit: stringField({ key: "colaSplit", value }),
    grammaticality,
    id: stringField({ key: "id", value }),
    text: stringField({ key: "text", value }),
  };
}

function stringField(input: {
  readonly key: string;
  readonly value: Record<string, unknown>;
}): string {
  const value = input.value[input.key];

  if (typeof value !== "string") {
    throw new Error(`A2 gold sentence field ${input.key} must be a string.`);
  }

  return value;
}

function sentenceAt(input: {
  readonly batch: DeepGrammarBatch;
  readonly index: number;
}): DeepGrammarSentence {
  const sentence = input.batch.sentences[input.index];

  if (sentence === undefined) {
    throw new Error(`Deep grammar batch omitted sentence index ${String(input.index)}.`);
  }

  return sentence;
}

function evaluateSentence(input: {
  readonly gold: A2GoldSentence;
  readonly sentence: DeepGrammarSentence;
}): EvaluatedSentence {
  const exact = input.sentence.verdict === input.gold.grammaticality;
  const unknown = input.sentence.verdict === "unknown";
  const confidentWrong = !exact && !flaggedSentence(input.sentence);
  const counts = countsFor({
    actual: input.sentence.verdict,
    confidentWrong,
    exact,
    expected: input.gold.grammaticality,
    unknown,
  });

  return {
    report: {
      ...counts,
      actual: input.sentence.verdict,
      colaSource: input.gold.colaSource,
      colaSplit: input.gold.colaSplit,
      confidence: input.sentence.confidence,
      diagnosticCodes: input.sentence.diagnostics.map((diagnostic) => diagnostic.code),
      engineActual: input.sentence.verdict,
      expected: input.gold.grammaticality,
      id: input.gold.id,
      node: input.sentence.node,
      text: input.gold.text,
    },
  };
}

function flaggedSentence(sentence: DeepGrammarSentence): boolean {
  return sentence.confidence < 1 && sentence.diagnostics.length > 0;
}

function countsFor(input: {
  readonly actual: DeepGrammarVerdict;
  readonly confidentWrong: boolean;
  readonly exact: boolean;
  readonly expected: "compliant" | "noncompliant";
  readonly unknown: boolean;
}): A2Counts {
  const sentences = 1;
  const exactMatches = input.exact ? 1 : 0;
  const unknown = input.unknown ? 1 : 0;

  return {
    accuracy: exactMatches / sentences,
    compliantGold: input.expected === "compliant" ? 1 : 0,
    confidentWrong: input.confidentWrong ? 1 : 0,
    exactMatches,
    noncompliantGold: input.expected === "noncompliant" ? 1 : 0,
    sentences,
    unknown,
    unknownRate: unknown / sentences,
  };
}

function sumCounts(evaluated: readonly EvaluatedSentence[]): A2Counts {
  const counts = evaluated.map((sentence) => sentence.report);
  const sentences = sum(counts.map((count) => count.sentences));
  const exactMatches = sum(counts.map((count) => count.exactMatches));
  const unknown = sum(counts.map((count) => count.unknown));

  return {
    accuracy: ratio({
      denominator: sentences,
      numerator: exactMatches,
    }),
    compliantGold: sum(counts.map((count) => count.compliantGold)),
    confidentWrong: sum(counts.map((count) => count.confidentWrong)),
    exactMatches,
    noncompliantGold: sum(counts.map((count) => count.noncompliantGold)),
    sentences,
    unknown,
    unknownRate: ratio({
      denominator: sentences,
      numerator: unknown,
    }),
  };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function ratio(input: { readonly denominator: number; readonly numerator: number }): number {
  return input.denominator === 0 ? 0 : input.numerator / input.denominator;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
