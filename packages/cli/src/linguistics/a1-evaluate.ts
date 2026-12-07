import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { fromRawLinguisticsDocument, type Node, type Span } from "@aaw/prose-ast/v1/index";

import { stableJson } from "./json.js";
import {
  loadSpecNormalizerCache,
  projectNormalizedDocument,
  specNormalizerApplication,
  specNormalizerReport,
  type SpecNormalizerApplication,
  type SpecNormalizerReport,
} from "./normalizer.js";
import { runRawLinguisticsPool } from "./pool.js";
import { defaultRawLinguisticsTool } from "./tool.js";
import type {
  RawLinguisticsDocument,
  RawLinguisticsDocumentJob,
  RawLinguisticsToken,
  RawLinguisticsToolOptions,
} from "./types.js";

export type A1EvaluationOptions = {
  readonly concurrency?: number | undefined;
  readonly goldDir: string;
  readonly normalizerCache?: string | undefined;
  readonly outFile: string;
  readonly queueLimit?: number | undefined;
  readonly tool?: RawLinguisticsToolOptions | undefined;
};

export type A1EvaluationReport = {
  readonly schemaVersion: "aaw/a1-evaluation/v0";
  readonly goldDir: string;
  readonly normalizer: SpecNormalizerReport;
  readonly totals: A1Counts;
  readonly tiers: readonly A1TierReport[];
  readonly sentences: readonly A1SentenceReport[];
  readonly tool: Record<string, unknown>;
};

export type A1Counts = {
  readonly confidentWrongTokens: number;
  readonly constituencyConfusion: A1ConstituencyConfusionReport;
  readonly dependencyConfusion: A1DependencyConfusionReport;
  readonly engineTokens: number;
  readonly extraEngineTokens: number;
  readonly flaggedPhraseNodes: number;
  readonly flaggedTokenMisses: number;
  readonly goldTokens: number;
  readonly ignoredGoldTokens: number;
  readonly matchedTokens: number;
  readonly modes: A1ModeReports;
  readonly phraseNodes: number;
};

export type A1ConstituencyConfusionReport = {
  readonly enginePhraseNodes: number;
  readonly exactMatches: number;
  readonly goldPhraseNodes: number;
  readonly labelOnly: {
    readonly count: number;
    readonly shareOfEnginePhraseNodes: number;
    readonly shareOfMisses: number;
    readonly systematicity: A1SystematicitySummary;
    readonly topPairs: readonly A1ConstituencyConfusionPair[];
  };
  readonly matchRate: number;
  readonly misses: number;
  readonly structural: {
    readonly engineSpansWithoutGold: number;
    readonly goldSpansWithoutEngine: number;
    readonly shareOfEnginePhraseNodes: number;
    readonly shareOfMisses: number;
    readonly shareOfGoldPhraseNodes: number;
  };
};

export type A1ConstituencyConfusionPair = {
  readonly count: number;
  readonly engine: string;
  readonly gold: string;
  readonly share: number;
};

export type A1DependencyConfusionReport = {
  readonly alignedTokens: number;
  readonly deprel: {
    readonly mismatchRate: number;
    readonly mismatches: number;
    readonly systematicity: A1SystematicitySummary;
    readonly topPairs: readonly A1DeprelConfusionPair[];
  };
  readonly head: {
    readonly deprelMismatchCooccurrence: {
      readonly count: number;
      readonly shareOfDeprelMismatches: number;
      readonly shareOfHeadMismatches: number;
    };
    readonly mismatchRate: number;
    readonly mismatches: number;
    readonly topHeadUposPairs: readonly A1HeadUposConfusionPair[];
  };
};

export type A1DeprelConfusionPair = {
  readonly count: number;
  readonly engine: string;
  readonly gold: string;
  readonly share: number;
};

export type A1HeadUposConfusionPair = {
  readonly count: number;
  readonly engineHeadUpos: string;
  readonly goldHeadUpos: string;
  readonly share: number;
};

export type A1SystematicitySummary = {
  readonly classification: "mixed" | "scattered" | "systematic";
  readonly summary: string;
  readonly top1Share: number;
  readonly top5Share: number;
  readonly top10Share: number;
  readonly uniquePairs: number;
};

export type A1ModeReports = {
  readonly schemeNormalized: A1ModeReport;
  readonly strict: A1ModeReport;
};

export type A1ModeReport = {
  readonly accuracy: number;
  readonly attributes: A1AttributeReports;
  readonly goldTokens: number;
  readonly matchedTokens: number;
};

export type A1AttributeReports = Record<A1AttributeKey, A1AttributeReport>;

export type A1AttributeReport = {
  readonly accuracy: number;
  readonly matchedTokens: number;
  readonly goldTokens: number;
};

export type A1AttributeKey = "deprel" | "head" | "lemma" | "morph" | "tag" | "upos";

export type A1TierReport = A1Counts & {
  readonly accuracy: number;
  readonly sentenceCount: number;
  readonly tier: string;
};

export type A1SentenceReport = A1Counts & {
  readonly accuracy: number;
  readonly diagnosticCodes: readonly string[];
  readonly id: string;
  readonly text: string;
  readonly tier: string;
};

type GoldFileSpec = {
  readonly fileName: string;
  readonly tier: string;
};

type GoldSet = GoldFileSpec & {
  readonly sentences: readonly Node[];
};

type GoldRecord = {
  readonly index: number;
  readonly sentence: Node;
  readonly tier: string;
};

type NormalizedGoldRecord = GoldRecord & {
  readonly normalizer: SpecNormalizerApplication;
};

type EvaluatedSentence = {
  readonly constituencyObservations: readonly ConstituencyObservation[];
  readonly outcomes: readonly GoldTokenOutcome[];
  readonly report: A1SentenceReport;
};

type ConstituencyObservation = {
  readonly engineCat: string;
  readonly goldCat: string | undefined;
  readonly kind: "exact" | "label-only" | "structural";
};

type EngineToken = {
  readonly node: Node | undefined;
  readonly ordinal: number;
  readonly token: RawLinguisticsToken;
};

type GoldToken = {
  readonly node: Node;
  readonly ordinal: number;
};

type GoldTokenOutcome = {
  readonly confidentWrong: boolean;
  readonly dependencyObservation: DependencyObservation | undefined;
  readonly flagged: boolean;
  readonly matched: boolean;
  readonly modes: A1TokenModeOutcomes;
};

type DependencyObservation = {
  readonly baseDeprelMatched: boolean;
  readonly engineBaseDeprel: string;
  readonly engineDeprel: string;
  readonly engineHead: string | null;
  readonly engineHeadUpos: string;
  readonly goldBaseDeprel: string;
  readonly goldDeprel: string;
  readonly goldHead: string | null;
  readonly goldHeadUpos: string;
  readonly headMatched: boolean;
};

type A1TokenModeOutcomes = Record<A1ModeKey, A1TokenModeOutcome>;

type A1TokenModeOutcome = {
  readonly attributes: Record<A1AttributeKey, boolean>;
  readonly matched: boolean;
};

type A1ModeKey = keyof A1ModeReports;

const defaultQueueLimit = 1_024;
const topConfusionLimit = 20;

const attributeKeys: readonly A1AttributeKey[] = [
  "upos",
  "tag",
  "lemma",
  "morph",
  "deprel",
  "head",
];

const goldFiles: readonly GoldFileSpec[] = [
  {
    fileName: "a1-hybrid.json",
    tier: "hybrid",
  },
  {
    fileName: "a1-imperative.json",
    tier: "imperative",
  },
  {
    fileName: "a1-spec-register.json",
    tier: "spec-register",
  },
  {
    fileName: "a1-ungrammatical.json",
    tier: "ungrammatical",
  },
];

export async function evaluateA1Gold(input: A1EvaluationOptions): Promise<A1EvaluationReport> {
  const resolvedGoldDir = resolve(input.goldDir);
  const normalizer = await loadSpecNormalizerCache({
    cachePath: input.normalizerCache,
    goldDir: resolvedGoldDir,
  });
  const sets = await Promise.all(
    goldFiles.map((spec) => readGoldSet({ goldDir: resolvedGoldDir, spec })),
  );
  const records = sets.flatMap((set) =>
    set.sentences.map((sentence, index) => ({
      index,
      sentence,
      tier: set.tier,
    })),
  );
  const normalizedRecords = records.map((record) => ({
    ...record,
    normalizer: specNormalizerApplication({
      cache: normalizer.cache,
      text: record.sentence.text,
      tier: record.tier,
    }),
  }));
  const outputs = await runRawLinguisticsPool({
    concurrency: input.concurrency ?? 1,
    jobs: normalizedRecords.map(jobFor),
    queueLimit: input.queueLimit ?? defaultQueueLimit,
    tool: input.tool ?? defaultRawLinguisticsTool(import.meta.url),
  });
  const evaluated = outputs.map((output) =>
    evaluateOutput({
      document: projectNormalizedDocument({
        application: recordAt({
          index: output.index,
          records: normalizedRecords,
        }).normalizer,
        document: output.output,
      }),
      record: recordAt({
        index: output.index,
        records: normalizedRecords,
      }),
    }),
  );
  const sentences = evaluated.map((sentence) => sentence.report);
  const tiers = sets.map((set) =>
    tierReport({
      evaluated: evaluated.filter((sentence) => sentence.report.tier === set.tier),
      tier: set.tier,
    }),
  );
  const report = {
    schemaVersion: "aaw/a1-evaluation/v0" as const,
    goldDir: input.goldDir,
    normalizer: specNormalizerReport({
      applications: normalizedRecords.map((record) => record.normalizer),
      cache: normalizer.cache,
      cachePath: normalizer.cachePath,
    }),
    totals: sumCounts(evaluated),
    tiers,
    sentences,
    tool: toolInfo(outputs.map((output) => output.output)),
  };
  const outFile = resolve(input.outFile);

  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, stableJson(report));

  return report;
}

function readGoldSet(input: {
  readonly goldDir: string;
  readonly spec: GoldFileSpec;
}): Promise<GoldSet> {
  return readFile(join(input.goldDir, input.spec.fileName), "utf8").then((content) => ({
    ...input.spec,
    sentences: goldSentences(JSON.parse(content)),
  }));
}

function goldSentences(value: unknown): readonly Node[] {
  if (!isRecord(value) || !Array.isArray(value["sentences"])) {
    throw new Error("A1 gold file must contain a sentences array.");
  }

  return value["sentences"] as readonly Node[];
}

function jobFor(record: NormalizedGoldRecord): RawLinguisticsDocumentJob {
  const id = `${record.tier}/${sanitizeId(sentenceId(record))}.txt#sentence-1`;

  return {
    content: record.sentence.text,
    sentenceSourceMap: [
      {
        headingPath: [],
        id,
        index: 0,
        markdownKind: "gold-sentence",
        span: record.sentence.span,
        text: record.sentence.text,
      },
    ],
    sentences: [
      {
        id,
        text: record.normalizer.normalizedText,
      },
    ],
    sourcePath: `${record.tier}/${sanitizeId(sentenceId(record))}.txt`,
  };
}

function evaluateOutput(input: {
  readonly document: RawLinguisticsDocument;
  readonly record: NormalizedGoldRecord;
}): EvaluatedSentence {
  const ast = fromRawLinguisticsDocument({
    document: input.document,
  });
  const sentence = firstSentence(input.document);
  const sentenceNode = ast.root.edges[0]?.node ?? ast.root;
  const engineTokenNodes = tokenNodes(sentenceNode);
  const engineTokens = sentence.tokens.map((token, ordinal) => ({
    node: engineTokenNodes[ordinal],
    ordinal,
    token,
  }));
  const allGoldTokens = tokenNodes(input.record.sentence).map((node, ordinal) => ({
    node,
    ordinal,
  }));
  const measurableGoldTokens = allGoldTokens.filter((gold) => !redactedPlaceholderToken(gold.node));
  const goldOutcomes = measurableGoldTokens.map((gold) =>
    goldTokenOutcome({
      engineTokens,
      gold,
      goldTokens: allGoldTokens,
    }),
  );
  const extraEngineOutcomes = engineTokens
    .filter(
      (engine) =>
        !allGoldTokens.some((gold) => overlaps(engine.token.span, requireSpan(gold.node))),
    )
    .map(extraEngineOutcome);
  const phrases = phraseNodes(sentenceNode);
  const goldPhrases = phraseNodes(input.record.sentence);
  const constituencyObservations = constituencyObservationsFor({
    enginePhrases: phrases,
    goldPhrases,
  });
  const modes = modeReports(goldOutcomes);
  const counts = {
    confidentWrongTokens: sumNumbers([
      goldOutcomes.filter((outcome) => outcome.confidentWrong).length,
      extraEngineOutcomes.filter((outcome) => outcome.confidentWrong).length,
    ]),
    constituencyConfusion: constituencyConfusionReport({
      enginePhrases: phrases,
      goldPhrases,
      observations: constituencyObservations,
    }),
    dependencyConfusion: dependencyConfusionReport(goldOutcomes),
    engineTokens: engineTokens.length,
    extraEngineTokens: extraEngineOutcomes.length,
    flaggedPhraseNodes: phrases.filter(flaggedNode).length,
    flaggedTokenMisses: sumNumbers([
      goldOutcomes.filter((outcome) => outcome.flagged).length,
      extraEngineOutcomes.filter((outcome) => outcome.flagged).length,
    ]),
    goldTokens: measurableGoldTokens.length,
    ignoredGoldTokens: allGoldTokens.length - measurableGoldTokens.length,
    matchedTokens: modes.strict.matchedTokens,
    modes,
    phraseNodes: phrases.length,
  };

  return {
    constituencyObservations,
    outcomes: goldOutcomes,
    report: {
      ...counts,
      accuracy: accuracy(counts),
      diagnosticCodes: diagnosticCodes(sentenceNode),
      id: sentenceId(input.record),
      text: input.record.sentence.text,
      tier: input.record.tier,
    },
  };
}

function goldTokenOutcome(input: {
  readonly engineTokens: readonly EngineToken[];
  readonly gold: GoldToken;
  readonly goldTokens: readonly GoldToken[];
}): GoldTokenOutcome {
  const overlappingEngine = input.engineTokens.filter((engine) =>
    overlaps(engine.token.span, requireSpan(input.gold.node)),
  );
  const [engine] = overlappingEngine;
  const aligned =
    overlappingEngine.length === 1 &&
    engine !== undefined &&
    overlappingGoldTokens({
      engine,
      goldTokens: input.goldTokens,
    }).length === 1;

  if (!aligned || engine === undefined) {
    const modes = emptyTokenModeOutcomes();

    return {
      confidentWrong: false,
      dependencyObservation: undefined,
      flagged: true,
      matched: false,
      modes,
    };
  }

  const modes = tokenModeOutcomes({
    engine,
    engineTokens: input.engineTokens,
    gold: input.gold.node,
    goldTokens: input.goldTokens,
  });
  const {
    strict: { matched },
  } = modes;
  const flagged = flaggedNode(engine.node);

  return {
    confidentWrong: !matched && !flagged,
    dependencyObservation: dependencyObservation({
      engine,
      engineTokens: input.engineTokens,
      gold: input.gold.node,
      goldTokens: input.goldTokens,
    }),
    flagged: !matched && flagged,
    matched,
    modes,
  };
}

function extraEngineOutcome(engine: EngineToken): GoldTokenOutcome {
  const flagged = flaggedNode(engine.node);
  const modes = emptyTokenModeOutcomes();

  return {
    confidentWrong: !flagged,
    dependencyObservation: undefined,
    flagged,
    matched: false,
    modes,
  };
}

function emptyTokenModeOutcomes(): A1TokenModeOutcomes {
  return {
    schemeNormalized: emptyTokenModeOutcome(),
    strict: emptyTokenModeOutcome(),
  };
}

function emptyTokenModeOutcome(): A1TokenModeOutcome {
  return {
    attributes: Object.fromEntries(attributeKeys.map((key) => [key, false])) as Record<
      A1AttributeKey,
      boolean
    >,
    matched: false,
  };
}

function dependencyObservation(input: {
  readonly engine: EngineToken;
  readonly engineTokens: readonly EngineToken[];
  readonly gold: Node;
  readonly goldTokens: readonly GoldToken[];
}): DependencyObservation {
  const engineDeprel = normalizedDeprel(input.engine.token.deprel);
  const goldDeprel = stringAttr(input.gold, "deprel") ?? "missing";
  const engineBaseDeprel = baseDeprel(engineDeprel) ?? "missing";
  const goldBaseDeprel = baseDeprel(goldDeprel) ?? "missing";
  const engineHead = engineHeadId({
    engine: input.engine,
    engineTokens: input.engineTokens,
    goldTokens: input.goldTokens,
  });
  const goldHead = headAttr(input.gold);

  return {
    baseDeprelMatched: engineBaseDeprel === goldBaseDeprel,
    engineBaseDeprel,
    engineDeprel,
    engineHead,
    engineHeadUpos: engineHeadUpos({
      engine: input.engine,
      engineTokens: input.engineTokens,
    }),
    goldBaseDeprel,
    goldDeprel,
    goldHead,
    goldHeadUpos: goldHeadUpos({
      gold: input.gold,
      goldTokens: input.goldTokens,
    }),
    headMatched: engineHead === goldHead,
  };
}

function tokenModeOutcomes(input: {
  readonly engine: EngineToken;
  readonly engineTokens: readonly EngineToken[];
  readonly gold: Node;
  readonly goldTokens: readonly GoldToken[];
}): A1TokenModeOutcomes {
  const base = {
    engineHead: engineHeadId({
      engine: input.engine,
      engineTokens: input.engineTokens,
      goldTokens: input.goldTokens,
    }),
    goldHead: headAttr(input.gold),
    goldMorph: recordAttr(input.gold, "morph"),
  };

  return {
    schemeNormalized: tokenModeOutcome({
      ...input,
      ...base,
      mode: "schemeNormalized",
    }),
    strict: tokenModeOutcome({
      ...input,
      ...base,
      mode: "strict",
    }),
  };
}

function tokenModeOutcome(input: {
  readonly engine: EngineToken;
  readonly engineHead: string | null;
  readonly gold: Node;
  readonly goldHead: string | null;
  readonly goldMorph: Readonly<Record<string, string>>;
  readonly mode: A1ModeKey;
}): A1TokenModeOutcome {
  const attributes = attributeMatches(input);

  return {
    attributes,
    matched:
      input.engine.token.text === input.gold.text && attributeKeys.every((key) => attributes[key]),
  };
}

function attributeMatches(input: {
  readonly engine: EngineToken;
  readonly engineHead: string | null;
  readonly gold: Node;
  readonly goldHead: string | null;
  readonly goldMorph: Readonly<Record<string, string>>;
  readonly mode: A1ModeKey;
}): Record<A1AttributeKey, boolean> {
  return {
    deprel:
      input.mode === "schemeNormalized"
        ? baseDeprel(normalizedDeprel(input.engine.token.deprel)) ===
          baseDeprel(stringAttr(input.gold, "deprel"))
        : normalizedDeprel(input.engine.token.deprel) === stringAttr(input.gold, "deprel"),
    head: input.engineHead === input.goldHead,
    lemma: input.engine.token.lemma === stringAttr(input.gold, "lemma"),
    morph:
      input.mode === "schemeNormalized"
        ? sameCommonMorph(input.engine.token.morph, input.goldMorph)
        : sameRecord(input.engine.token.morph, input.goldMorph),
    tag: input.engine.token.tag === stringAttr(input.gold, "tag"),
    upos: input.engine.token.pos === stringAttr(input.gold, "pos"),
  };
}

function baseDeprel(value: string | null): string | null {
  return value?.split(":")[0] ?? null;
}

function engineHeadId(input: {
  readonly engine: EngineToken;
  readonly engineTokens: readonly EngineToken[];
  readonly goldTokens: readonly GoldToken[];
}): string | null {
  if (input.engine.token.head === null) {
    return null;
  }

  const headOrdinal = input.engine.token.head;
  const head = input.engineTokens.find((engine) => engine.ordinal === headOrdinal);
  const headNode = head?.node;

  return headNode === undefined
    ? `t${String(headOrdinal + 1)}`
    : (input.goldTokens.find((gold) => overlaps(requireSpan(headNode), requireSpan(gold.node)))
        ?.node.id ?? `t${String(headOrdinal + 1)}`);
}

function engineHeadUpos(input: {
  readonly engine: EngineToken;
  readonly engineTokens: readonly EngineToken[];
}): string {
  if (input.engine.token.head === null) {
    return "ROOT";
  }

  return (
    input.engineTokens.find((engine) => engine.ordinal === input.engine.token.head)?.token.pos ??
    "missing"
  );
}

function goldHeadUpos(input: {
  readonly gold: Node;
  readonly goldTokens: readonly GoldToken[];
}): string {
  const head = headAttr(input.gold);

  if (head === null) {
    return "ROOT";
  }

  const headToken = input.goldTokens.find((gold) => gold.node.id === head);

  return headToken === undefined ? "missing" : (stringAttr(headToken.node, "pos") ?? "missing");
}

function overlappingGoldTokens(input: {
  readonly engine: EngineToken;
  readonly goldTokens: readonly GoldToken[];
}): readonly GoldToken[] {
  return input.goldTokens.filter((gold) =>
    overlaps(input.engine.token.span, requireSpan(gold.node)),
  );
}

function firstSentence(
  document: RawLinguisticsDocument,
): RawLinguisticsDocument["raw"]["sentences"][number] {
  const [sentence] = document.raw.sentences;

  if (sentence === undefined) {
    throw new Error(
      `No raw sentence emitted for ${document.source.path}: ${JSON.stringify(document.raw.diagnostics)}`,
    );
  }

  return sentence;
}

function recordAt(input: {
  readonly index: number;
  readonly records: readonly NormalizedGoldRecord[];
}): NormalizedGoldRecord {
  const record = input.records[input.index];

  if (record === undefined) {
    throw new Error(`No A1 gold record for raw output ${String(input.index)}.`);
  }

  return record;
}

function tierReport(input: {
  readonly evaluated: readonly EvaluatedSentence[];
  readonly tier: string;
}): A1TierReport {
  const counts = sumCounts(input.evaluated);

  return {
    ...counts,
    accuracy: accuracy(counts),
    sentenceCount: input.evaluated.length,
    tier: input.tier,
  };
}

function sumCounts(evaluated: readonly EvaluatedSentence[]): A1Counts {
  const reports = evaluated.map((sentence) => sentence.report);

  return {
    ...reports.reduce(
      (sum, report) => ({
        confidentWrongTokens: sum.confidentWrongTokens + report.confidentWrongTokens,
        constituencyConfusion: emptyConstituencyConfusionReport(),
        engineTokens: sum.engineTokens + report.engineTokens,
        extraEngineTokens: sum.extraEngineTokens + report.extraEngineTokens,
        flaggedPhraseNodes: sum.flaggedPhraseNodes + report.flaggedPhraseNodes,
        flaggedTokenMisses: sum.flaggedTokenMisses + report.flaggedTokenMisses,
        goldTokens: sum.goldTokens + report.goldTokens,
        ignoredGoldTokens: sum.ignoredGoldTokens + report.ignoredGoldTokens,
        matchedTokens: sum.matchedTokens + report.matchedTokens,
        modes: sumModes([sum.modes, report.modes]),
        phraseNodes: sum.phraseNodes + report.phraseNodes,
      }),
      {
        confidentWrongTokens: 0,
        constituencyConfusion: emptyConstituencyConfusionReport(),
        engineTokens: 0,
        extraEngineTokens: 0,
        flaggedPhraseNodes: 0,
        flaggedTokenMisses: 0,
        goldTokens: 0,
        ignoredGoldTokens: 0,
        matchedTokens: 0,
        modes: emptyModeReports(),
        phraseNodes: 0,
      },
    ),
    dependencyConfusion: dependencyConfusionReport(
      evaluated.flatMap((sentence) => sentence.outcomes),
    ),
    constituencyConfusion: constituencyConfusionReport({
      enginePhrases: [],
      goldPhrases: [],
      observations: evaluated.flatMap((sentence) => sentence.constituencyObservations),
      structuralGoldSpansWithoutEngine: sumNumbers(
        reports.map((report) => report.constituencyConfusion.structural.goldSpansWithoutEngine),
      ),
      totalGoldPhraseNodes: sumNumbers(
        reports.map((report) => report.constituencyConfusion.goldPhraseNodes),
      ),
    }),
  };
}

function constituencyObservationsFor(input: {
  readonly enginePhrases: readonly Node[];
  readonly goldPhrases: readonly Node[];
}): readonly ConstituencyObservation[] {
  const goldBySpan = phrasesBySpan(input.goldPhrases);

  return input.enginePhrases.map((engine) => {
    const engineCat = catAttr(engine);
    const engineCats = catCandidates(engine);
    const goldCats = goldBySpan[spanKey(engine.span)] ?? [];
    const matchedCat = engineCats.find((cat) => goldCats.includes(cat));

    if (matchedCat !== undefined) {
      return {
        engineCat,
        goldCat: matchedCat,
        kind: "exact",
      };
    }

    const [goldCat] = goldCats;

    return goldCat === undefined
      ? {
          engineCat,
          goldCat: undefined,
          kind: "structural",
        }
      : {
          engineCat,
          goldCat,
          kind: "label-only",
        };
  });
}

function constituencyConfusionReport(input: {
  readonly enginePhrases: readonly Node[];
  readonly goldPhrases: readonly Node[];
  readonly observations: readonly ConstituencyObservation[];
  readonly structuralGoldSpansWithoutEngine?: number | undefined;
  readonly totalGoldPhraseNodes?: number | undefined;
}): A1ConstituencyConfusionReport {
  const labelOnly = input.observations.filter((observation) => observation.kind === "label-only");
  const structural = input.observations.filter((observation) => observation.kind === "structural");
  const exactMatches = input.observations.filter(
    (observation) => observation.kind === "exact",
  ).length;
  const misses = labelOnly.length + structural.length;
  const goldPhraseNodes = input.totalGoldPhraseNodes ?? input.goldPhrases.length;
  const goldSpansWithoutEngine =
    input.structuralGoldSpansWithoutEngine ??
    missingSpanCount({
      candidates: input.goldPhrases,
      reference: input.enginePhrases,
    });

  return {
    enginePhraseNodes: input.observations.length,
    exactMatches,
    goldPhraseNodes,
    labelOnly: {
      count: labelOnly.length,
      shareOfEnginePhraseNodes: share({
        denominator: input.observations.length,
        numerator: labelOnly.length,
      }),
      shareOfMisses: share({
        denominator: misses,
        numerator: labelOnly.length,
      }),
      systematicity: systematicitySummary({
        pairs: constituencyPairCounts(labelOnly),
        subject: "gold→engine constituency label pairs",
      }),
      topPairs: constituencyPairs(labelOnly),
    },
    matchRate: ratio({
      denominator: input.observations.length,
      numerator: exactMatches,
    }),
    misses,
    structural: {
      engineSpansWithoutGold: structural.length,
      goldSpansWithoutEngine,
      shareOfEnginePhraseNodes: share({
        denominator: input.observations.length,
        numerator: structural.length,
      }),
      shareOfGoldPhraseNodes: share({
        denominator: goldPhraseNodes,
        numerator: goldSpansWithoutEngine,
      }),
      shareOfMisses: share({
        denominator: misses,
        numerator: structural.length,
      }),
    },
  };
}

function constituencyPairs(
  observations: readonly ConstituencyObservation[],
): readonly A1ConstituencyConfusionPair[] {
  return constituencyPairCounts(observations)
    .slice(0, topConfusionLimit)
    .map((item) => ({
      count: item.count,
      engine: item.engine,
      gold: item.gold,
      share: item.share,
    }));
}

function constituencyPairCounts(
  observations: readonly ConstituencyObservation[],
): readonly A1ConstituencyConfusionPair[] {
  return sortedCounts({
    items: observations,
    keyFor: (observation) => `${observation.goldCat ?? "missing"}\t${observation.engineCat}`,
  }).map((item) => {
    const [gold, engine] = splitPairKey(item.key);

    return {
      count: item.count,
      engine,
      gold,
      share: item.share,
    };
  });
}

function emptyConstituencyConfusionReport(): A1ConstituencyConfusionReport {
  return constituencyConfusionReport({
    enginePhrases: [],
    goldPhrases: [],
    observations: [],
  });
}

function dependencyConfusionReport(
  outcomes: readonly GoldTokenOutcome[],
): A1DependencyConfusionReport {
  const observations = outcomes.flatMap((outcome) =>
    outcome.dependencyObservation === undefined ? [] : [outcome.dependencyObservation],
  );
  const deprelMismatches = observations.filter((observation) => !observation.baseDeprelMatched);
  const headMismatches = observations.filter((observation) => !observation.headMatched);
  const headAndDeprelMismatches = headMismatches.filter(
    (observation) => !observation.baseDeprelMatched,
  );

  return {
    alignedTokens: observations.length,
    deprel: {
      mismatchRate: ratio({
        denominator: observations.length,
        numerator: deprelMismatches.length,
      }),
      mismatches: deprelMismatches.length,
      systematicity: systematicitySummary({
        pairs: deprelPairCounts(deprelMismatches),
        subject: "base-deprel pairs",
      }),
      topPairs: deprelPairs(deprelMismatches),
    },
    head: {
      deprelMismatchCooccurrence: {
        count: headAndDeprelMismatches.length,
        shareOfDeprelMismatches: ratio({
          denominator: deprelMismatches.length,
          numerator: headAndDeprelMismatches.length,
        }),
        shareOfHeadMismatches: ratio({
          denominator: headMismatches.length,
          numerator: headAndDeprelMismatches.length,
        }),
      },
      mismatchRate: ratio({
        denominator: observations.length,
        numerator: headMismatches.length,
      }),
      mismatches: headMismatches.length,
      topHeadUposPairs: headUposPairs(headMismatches),
    },
  };
}

function deprelPairs(
  observations: readonly DependencyObservation[],
): readonly A1DeprelConfusionPair[] {
  return deprelPairCounts(observations)
    .slice(0, topConfusionLimit)
    .map((item) => ({
      count: item.count,
      engine: item.engine,
      gold: item.gold,
      share: item.share,
    }));
}

function deprelPairCounts(
  observations: readonly DependencyObservation[],
): readonly A1DeprelConfusionPair[] {
  return sortedCounts({
    items: observations,
    keyFor: (observation) => `${observation.goldBaseDeprel}\t${observation.engineBaseDeprel}`,
  }).map((item) => {
    const [gold, engine] = splitPairKey(item.key);

    return {
      count: item.count,
      engine,
      gold,
      share: item.share,
    };
  });
}

function headUposPairs(
  observations: readonly DependencyObservation[],
): readonly A1HeadUposConfusionPair[] {
  return sortedCounts({
    items: observations,
    keyFor: (observation) => `${observation.goldHeadUpos}\t${observation.engineHeadUpos}`,
  })
    .slice(0, topConfusionLimit)
    .map((item) => {
      const [goldHeadUpos, engineHeadUpos] = splitPairKey(item.key);

      return {
        count: item.count,
        engineHeadUpos,
        goldHeadUpos,
        share: item.share,
      };
    });
}

function systematicitySummary(input: {
  readonly pairs: readonly Pick<A1DeprelConfusionPair, "count" | "share">[];
  readonly subject: string;
}): A1SystematicitySummary {
  const { pairs } = input;
  const top1Share = shareForTop({ pairs, size: 1 });
  const top5Share = shareForTop({ pairs, size: 5 });
  const top10Share = shareForTop({ pairs, size: 10 });
  const classification = systematicityClassification(top10Share);

  return {
    classification,
    summary: `${classification}: top 10 ${input.subject} cover ${(top10Share * 100).toFixed(2)}% of mismatches.`,
    top1Share,
    top5Share,
    top10Share,
    uniquePairs: pairs.length,
  };
}

function systematicityClassification(value: number): A1SystematicitySummary["classification"] {
  return value >= 0.75 ? "systematic" : value >= 0.5 ? "mixed" : "scattered";
}

function shareForTop(input: {
  readonly pairs: readonly Pick<A1DeprelConfusionPair, "share">[];
  readonly size: number;
}): number {
  return sumNumbers(input.pairs.slice(0, input.size).map((pair) => pair.share));
}

function share(input: { readonly denominator: number; readonly numerator: number }): number {
  return input.denominator === 0 ? 0 : input.numerator / input.denominator;
}

function sortedCounts<T>(input: {
  readonly items: readonly T[];
  readonly keyFor: (item: T) => string;
}): readonly { readonly count: number; readonly key: string; readonly share: number }[] {
  const counts = input.items.reduce<Record<string, number>>(
    (sum, report) => ({
      ...sum,
      [input.keyFor(report)]: (sum[input.keyFor(report)] ?? 0) + 1,
    }),
    {},
  );
  const total = input.items.length;

  return Object.entries(counts)
    .map(([key, count]) => ({
      count,
      key,
      share: ratio({ denominator: total, numerator: count }),
    }))
    .sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
}

function splitPairKey(value: string): readonly [string, string] {
  const [left, right] = value.split("\t");

  return [left ?? "missing", right ?? "missing"];
}

function modeReports(outcomes: readonly GoldTokenOutcome[]): A1ModeReports {
  return {
    schemeNormalized: modeReport({
      mode: "schemeNormalized",
      outcomes,
    }),
    strict: modeReport({
      mode: "strict",
      outcomes,
    }),
  };
}

function modeReport(input: {
  readonly mode: A1ModeKey;
  readonly outcomes: readonly GoldTokenOutcome[];
}): A1ModeReport {
  const goldTokens = input.outcomes.length;
  const matchedTokens = input.outcomes.filter(
    (outcome) => outcome.modes[input.mode].matched,
  ).length;

  return {
    accuracy: ratio({ denominator: goldTokens, numerator: matchedTokens }),
    attributes: attributeReports({
      mode: input.mode,
      outcomes: input.outcomes,
    }),
    goldTokens,
    matchedTokens,
  };
}

function attributeReports(input: {
  readonly mode: A1ModeKey;
  readonly outcomes: readonly GoldTokenOutcome[];
}): A1AttributeReports {
  return Object.fromEntries(
    attributeKeys.map((key) => {
      const matchedTokens = input.outcomes.filter(
        (outcome) => outcome.modes[input.mode].attributes[key],
      ).length;

      return [
        key,
        {
          accuracy: ratio({
            denominator: input.outcomes.length,
            numerator: matchedTokens,
          }),
          goldTokens: input.outcomes.length,
          matchedTokens,
        },
      ];
    }),
  ) as A1AttributeReports;
}

function sumModes(modes: readonly A1ModeReports[]): A1ModeReports {
  return {
    schemeNormalized: sumMode(modes.map((mode) => mode.schemeNormalized)),
    strict: sumMode(modes.map((mode) => mode.strict)),
  };
}

function sumMode(modes: readonly A1ModeReport[]): A1ModeReport {
  const goldTokens = sumNumbers(modes.map((mode) => mode.goldTokens));
  const matchedTokens = sumNumbers(modes.map((mode) => mode.matchedTokens));

  return {
    accuracy: ratio({ denominator: goldTokens, numerator: matchedTokens }),
    attributes: sumAttributes(modes.map((mode) => mode.attributes)),
    goldTokens,
    matchedTokens,
  };
}

function sumAttributes(attributes: readonly A1AttributeReports[]): A1AttributeReports {
  return Object.fromEntries(
    attributeKeys.map((key) => {
      const goldTokens = sumNumbers(attributes.map((item) => item[key].goldTokens));
      const matchedTokens = sumNumbers(attributes.map((item) => item[key].matchedTokens));

      return [
        key,
        {
          accuracy: ratio({ denominator: goldTokens, numerator: matchedTokens }),
          goldTokens,
          matchedTokens,
        },
      ];
    }),
  ) as A1AttributeReports;
}

function emptyModeReports(): A1ModeReports {
  return {
    schemeNormalized: emptyModeReport(),
    strict: emptyModeReport(),
  };
}

function emptyModeReport(): A1ModeReport {
  return {
    accuracy: 1,
    attributes: Object.fromEntries(
      attributeKeys.map((key) => [
        key,
        {
          accuracy: 1,
          goldTokens: 0,
          matchedTokens: 0,
        },
      ]),
    ) as A1AttributeReports,
    goldTokens: 0,
    matchedTokens: 0,
  };
}

function accuracy(counts: A1Counts): number {
  return ratio({
    denominator: counts.goldTokens,
    numerator: counts.matchedTokens,
  });
}

function tokenNodes(node: Node): readonly Node[] {
  return [
    ...(node.attrs["level"] === "token" || legacyKind(node, "Token") ? [node] : []),
    ...edgesFor(node).flatMap((edge) => tokenNodes(edge.node)),
  ];
}

function redactedPlaceholderToken(node: Node): boolean {
  return /^_+$/u.test(node.text);
}

function phraseNodes(node: Node): readonly Node[] {
  return [
    ...(node.attrs["level"] === "phrase" ||
    node.attrs["level"] === "clause" ||
    legacyKind(node, "Phrase")
      ? [node]
      : []),
    ...edgesFor(node).flatMap((edge) => phraseNodes(edge.node)),
  ];
}

function legacyKind(node: Node, kind: string): boolean {
  return node.kind === kind;
}

function phrasesBySpan(nodes: readonly Node[]): Record<string, readonly string[]> {
  return nodes.reduce<Record<string, readonly string[]>>(
    (sum, node) => ({
      ...sum,
      [spanKey(node.span)]: [...(sum[spanKey(node.span)] ?? []), catAttr(node)],
    }),
    {},
  );
}

function missingSpanCount(input: {
  readonly candidates: readonly Node[];
  readonly reference: readonly Node[];
}): number {
  const referenceSpans = new Set(input.reference.map((node) => spanKey(node.span)));

  return input.candidates.filter((node) => !referenceSpans.has(spanKey(node.span))).length;
}

function spanKey(span: Span | null): string {
  return span === null ? "null" : `${String(span.start)}:${String(span.end)}`;
}

function catAttr(node: Node): string {
  const cat = stringAttr(node, "cat") ?? "missing";
  const func = stringAttr(node, "func");

  return func === null ? cat : `${cat}-${func}`;
}

function catCandidates(node: Node): readonly string[] {
  const cat = stringAttr(node, "cat") ?? "missing";
  const effective = catAttr(node);

  return effective === cat ? [cat] : [effective, cat];
}

function diagnosticCodes(node: Node): readonly string[] {
  return Array.from(
    new Set([
      ...diagnosticsFor(node).map((diagnostic) => diagnostic.code),
      ...edgesFor(node).flatMap((edge) => diagnosticCodes(edge.node)),
    ]),
  ).sort((left, right) => left.localeCompare(right));
}

function edgesFor(node: Node): readonly Node["edges"][number][] {
  return node.edges ?? [];
}

function diagnosticsFor(node: Node): Node["diagnostics"] {
  return node.diagnostics ?? [];
}

function sentenceId(record: GoldRecord): string {
  return (
    stringAttr(record.sentence, "sent_id") ??
    record.sentence.id ??
    `${record.tier}-${String(record.index)}`
  );
}

function sanitizeId(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/gu, "_");
}

function flaggedNode(node: Node | undefined): boolean {
  return node === undefined || (node.confidence < 1 && node.diagnostics.length > 0);
}

function requireSpan(node: Node): Span {
  return node.span ?? { start: 0, end: 0 };
}

function overlaps(left: Span, right: Span): boolean {
  return left.start < right.end && right.start < left.end;
}

function normalizedDeprel(value: string): string {
  return value === "ROOT" ? "root" : value;
}

function stringAttr(node: Node, key: string): string | null {
  const value = node.attrs[key];

  return typeof value === "string" ? value : null;
}

function headAttr(node: Node): string | null {
  const value = node.attrs["head"];

  return typeof value === "string" || value === null ? value : null;
}

function recordAttr(node: Node, key: string): Readonly<Record<string, string>> {
  const value = node.attrs[key];

  return isStringRecord(value) ? value : {};
}

function isStringRecord(value: unknown): value is Readonly<Record<string, string>> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function sameRecord(
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
): boolean {
  const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])).sort((a, b) =>
    a.localeCompare(b),
  );

  return keys.every((key) => left[key] === right[key]);
}

function sameCommonMorph(
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
): boolean {
  const commonKeys = Object.keys(left)
    .filter((key) => right[key] !== undefined)
    .sort((a, b) => a.localeCompare(b));

  return commonKeys.every((key) => left[key] === right[key]);
}

function sumNumbers(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}

function ratio(input: { readonly denominator: number; readonly numerator: number }): number {
  return input.denominator === 0 ? 1 : input.numerator / input.denominator;
}

function toolInfo(documents: readonly RawLinguisticsDocument[]): Record<string, unknown> {
  return documents[0]?.raw.tool ?? {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
