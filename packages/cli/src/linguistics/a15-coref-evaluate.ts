import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { sort } from "ramda";

import {
  spawnRawCorefClient,
  type RawCorefBatch,
  type RawCorefDocument,
  type RawCorefDocumentInput,
  type RawCorefMention,
  type RawCorefToolOptions,
} from "./coref-process.js";
import { stableJson, stableJsonLine } from "./json.js";
import { defaultRawCorefTool } from "./tool.js";

export type A15CorefEvaluationOptions = {
  readonly backends?: readonly string[] | undefined;
  readonly confidenceThreshold?: number | undefined;
  readonly goldFile: string;
  readonly outFile: string;
  readonly tool?: RawCorefToolOptions | undefined;
};

export type A15CorefEvaluationReport = {
  readonly schemaVersion: "aaw/a1.5-coref-evaluation/v0";
  readonly confidenceThreshold: number;
  readonly engines: readonly A15CorefEngineReport[];
  readonly goldFile: string;
  readonly goldSummary: A15GoldSummary;
  readonly recommendation: A15CorefRecommendation | null;
};

export type A15CorefRecommendation = {
  readonly backend: string;
  readonly reason: string;
};

export type A15GoldSummary = {
  readonly clusters: number;
  readonly documents: number;
  readonly mentions: number;
};

export type A15CorefEngineReport = {
  readonly backend: string;
  readonly deterministic: boolean;
  readonly documents: readonly A15CorefDocumentReport[];
  readonly metrics: A15CorefMetrics;
  readonly tool: Record<string, unknown>;
};

export type A15CorefDocumentReport = {
  readonly confidentWrongLinks: number;
  readonly docId: string;
  readonly metrics: A15CorefMetrics;
};

export type A15CorefMetrics = {
  readonly clusters: {
    readonly engine: number;
    readonly gold: number;
  };
  readonly conll: {
    readonly f1: number;
    readonly metrics: {
      readonly bCubed: Prf;
      readonly ceafPhi4: Prf;
      readonly muc: Prf;
    };
  };
  readonly confidentWrongLinks: number;
  readonly mentions: {
    readonly engine: number;
    readonly exactMatches: number;
    readonly gold: number;
    readonly precision: number;
    readonly recall: number;
  };
};

export type Prf = {
  readonly f1: number;
  readonly precision: number;
  readonly recall: number;
};

type A15GoldFile = {
  readonly documents: readonly A15GoldDocument[];
};

type A15GoldDocument = {
  readonly clusters: readonly (readonly GoldMention[])[];
  readonly docId: string;
  readonly text: string;
};

type GoldMention = {
  readonly end: number;
  readonly start: number;
  readonly text: string;
};

type CorefDocumentPair = {
  readonly engine: RawCorefDocument;
  readonly gold: A15GoldDocument;
};

type Cluster = readonly Mention[];

type Mention = {
  readonly confidence?: number | undefined;
  readonly end: number;
  readonly key: string;
  readonly start: number;
  readonly text: string;
};

const defaultBackends = ["f-coref", "lingmess"] as const;
const defaultConfidenceThreshold = 0.9;

export async function evaluateA15CorefGold(
  input: A15CorefEvaluationOptions,
): Promise<A15CorefEvaluationReport> {
  const resolvedGoldFile = resolve(input.goldFile);
  const confidenceThreshold = input.confidenceThreshold ?? defaultConfidenceThreshold;
  const gold = goldFile(JSON.parse(await readFile(resolvedGoldFile, "utf8")));
  const documents = gold.documents.map((document) => ({
    id: document.docId,
    text: document.text,
  }));
  const engines = await evaluateBackends({
    backends: input.backends ?? defaultBackends,
    documents,
    goldDocuments: gold.documents,
    metaUrl: import.meta.url,
    tool: input.tool,
    confidenceThreshold,
  });
  const report = {
    schemaVersion: "aaw/a1.5-coref-evaluation/v0" as const,
    confidenceThreshold,
    engines,
    goldFile: input.goldFile,
    goldSummary: goldSummary(gold.documents),
    recommendation: recommendation(engines),
  };
  const outFile = resolve(input.outFile);

  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, stableJson(report));

  return report;
}

function evaluateBackends(input: {
  readonly backends: readonly string[];
  readonly documents: readonly RawCorefDocumentInput[];
  readonly goldDocuments: readonly A15GoldDocument[];
  readonly metaUrl: string;
  readonly tool?: RawCorefToolOptions | undefined;
  readonly confidenceThreshold: number;
}): Promise<readonly A15CorefEngineReport[]> {
  return input.backends.reduce<Promise<readonly A15CorefEngineReport[]>>(
    async (promise, backend) => [
      ...(await promise),
      await evaluateBackend({
        backend,
        documents: input.documents,
        goldDocuments: input.goldDocuments,
        metaUrl: input.metaUrl,
        tool: input.tool,
        confidenceThreshold: input.confidenceThreshold,
      }),
    ],
    Promise.resolve([]),
  );
}

async function evaluateBackend(input: {
  readonly backend: string;
  readonly documents: readonly RawCorefDocumentInput[];
  readonly goldDocuments: readonly A15GoldDocument[];
  readonly metaUrl: string;
  readonly tool?: RawCorefToolOptions | undefined;
  readonly confidenceThreshold: number;
}): Promise<A15CorefEngineReport> {
  const tool = toolForBackend({
    backend: input.backend,
    metaUrl: input.metaUrl,
    tool: input.tool,
  });
  const first = await runCoref({
    documents: input.documents,
    tool,
  });
  const second = await runCoref({
    documents: input.documents,
    tool,
  });
  const deterministic = stableJsonLine(first) === stableJsonLine(second);
  const pairs = input.goldDocuments.map((gold) => ({
    engine: requireEngineDocument({
      batch: first,
      docId: gold.docId,
    }),
    gold,
  }));
  const documents = pairs.map((pair) =>
    documentReport({
      ...pair,
      confidenceThreshold: input.confidenceThreshold,
    }),
  );

  return {
    backend: input.backend,
    deterministic,
    documents,
    metrics: sumMetrics(documents.map((document) => document.metrics)),
    tool: first.tool,
  };
}

async function runCoref(input: {
  readonly documents: readonly RawCorefDocumentInput[];
  readonly tool: RawCorefToolOptions;
}): Promise<RawCorefBatch> {
  const client = spawnRawCorefClient(input.tool);

  try {
    return await client.analyze(input.documents);
  } finally {
    await client.close();
  }
}

function toolForBackend(input: {
  readonly backend: string;
  readonly metaUrl: string;
  readonly tool?: RawCorefToolOptions | undefined;
}): RawCorefToolOptions {
  const base = input.tool ?? defaultRawCorefTool(input.metaUrl);

  return {
    command: base.command,
    args: [...base.args, "--backend", input.backend],
  };
}

function requireEngineDocument(input: {
  readonly batch: RawCorefBatch;
  readonly docId: string;
}): RawCorefDocument {
  const document = input.batch.documents.find((candidate) => candidate.id === input.docId);

  if (document === undefined) {
    throw new Error(`Coref backend returned no document for ${input.docId}.`);
  }

  return document;
}

function documentReport(
  input: CorefDocumentPair & { readonly confidenceThreshold: number },
): A15CorefDocumentReport {
  const metrics = metricsFor({
    confidenceThreshold: input.confidenceThreshold,
    engine: clustersFromRaw(input.engine.clusters),
    gold: clustersFromGold(input.gold.clusters),
  });

  return {
    confidentWrongLinks: metrics.confidentWrongLinks,
    docId: input.gold.docId,
    metrics,
  };
}

function metricsFor(input: {
  readonly confidenceThreshold: number;
  readonly engine: readonly Cluster[];
  readonly gold: readonly Cluster[];
}): A15CorefMetrics {
  const mentionMatches = exactMentionMatches({
    engine: input.engine,
    gold: input.gold,
  });
  const muc = mucPrf({
    response: input.engine,
    reference: input.gold,
  });
  const bCubed = bCubedPrf({
    response: input.engine,
    reference: input.gold,
  });
  const ceafPhi4 = ceafPhi4Prf({
    response: input.engine,
    reference: input.gold,
  });

  return {
    clusters: {
      engine: input.engine.length,
      gold: input.gold.length,
    },
    conll: {
      f1: average([muc.f1, bCubed.f1, ceafPhi4.f1]),
      metrics: {
        bCubed,
        ceafPhi4,
        muc,
      },
    },
    confidentWrongLinks: confidentWrongLinks({
      confidenceThreshold: input.confidenceThreshold,
      engine: input.engine,
      gold: input.gold,
    }),
    mentions: {
      engine: mentionCount(input.engine),
      exactMatches: mentionMatches,
      gold: mentionCount(input.gold),
      precision: ratio({
        denominator: mentionCount(input.engine),
        numerator: mentionMatches,
      }),
      recall: ratio({
        denominator: mentionCount(input.gold),
        numerator: mentionMatches,
      }),
    },
  };
}

function clustersFromGold(clusters: readonly (readonly GoldMention[])[]): readonly Cluster[] {
  return clusters.map((cluster) =>
    cluster.map((mention) => ({
      confidence: 1,
      end: mention.end,
      key: mentionKey(mention),
      start: mention.start,
      text: mention.text,
    })),
  );
}

function clustersFromRaw(clusters: readonly (readonly RawCorefMention[])[]): readonly Cluster[] {
  return clusters.map((cluster) =>
    cluster.map((mention) => {
      const confidence = confidenceAttr(mention);

      return {
        ...(confidence === undefined ? {} : { confidence }),
        end: mention.end,
        key: mentionKey(mention),
        start: mention.start,
        text: mention.text,
      };
    }),
  );
}

function exactMentionMatches(input: {
  readonly engine: readonly Cluster[];
  readonly gold: readonly Cluster[];
}): number {
  const goldKeys = new Set(input.gold.flat().map((mention) => mention.key));

  return input.engine.flat().filter((mention) => goldKeys.has(mention.key)).length;
}

function confidentWrongLinks(input: {
  readonly confidenceThreshold: number;
  readonly engine: readonly Cluster[];
  readonly gold: readonly Cluster[];
}): number {
  const goldMap = clusterMap(input.gold);

  return input.engine.reduce(
    (sum, cluster) =>
      sum +
      cluster.slice(1).filter((mention) =>
        confidentWrongLink({
          confidenceThreshold: input.confidenceThreshold,
          goldMap,
          mention,
          representative: cluster[0],
        }),
      ).length,
    0,
  );
}

function confidentWrongLink(input: {
  readonly confidenceThreshold: number;
  readonly goldMap: Readonly<Record<string, number>>;
  readonly mention: Mention;
  readonly representative: Mention | undefined;
}): boolean {
  if (
    input.representative === undefined ||
    input.mention.confidence === undefined ||
    input.mention.confidence < input.confidenceThreshold
  ) {
    return false;
  }

  const representativeCluster = input.goldMap[input.representative.key];
  const mentionCluster = input.goldMap[input.mention.key];

  return (
    representativeCluster === undefined ||
    mentionCluster === undefined ||
    representativeCluster !== mentionCluster
  );
}

function mucPrf(input: {
  readonly reference: readonly Cluster[];
  readonly response: readonly Cluster[];
}): Prf {
  return {
    f1: f1({
      precision: mucScore({ clusters: input.response, partition: clusterMap(input.reference) }),
      recall: mucScore({ clusters: input.reference, partition: clusterMap(input.response) }),
    }),
    precision: mucScore({ clusters: input.response, partition: clusterMap(input.reference) }),
    recall: mucScore({ clusters: input.reference, partition: clusterMap(input.response) }),
  };
}

function mucScore(input: {
  readonly clusters: readonly Cluster[];
  readonly partition: Readonly<Record<string, number>>;
}): number {
  const counts = input.clusters.reduce(
    (sum, cluster) => {
      const partitionCount = new Set(
        cluster.map((mention) => String(input.partition[mention.key] ?? `missing:${mention.key}`)),
      ).size;

      return {
        denominator: sum.denominator + Math.max(0, cluster.length - 1),
        numerator: sum.numerator + Math.max(0, cluster.length - partitionCount),
      };
    },
    {
      denominator: 0,
      numerator: 0,
    },
  );

  return ratio(counts);
}

function bCubedPrf(input: {
  readonly reference: readonly Cluster[];
  readonly response: readonly Cluster[];
}): Prf {
  const referenceMap = clusterMap(input.reference);
  const responseMap = clusterMap(input.response);
  const precision = average(
    input.response.flat().map((mention) =>
      bCubedMention({
        mention,
        reference: input.reference,
        referenceMap,
        response: input.response,
        responseMap,
      }),
    ),
  );
  const recall = average(
    input.reference.flat().map((mention) =>
      bCubedMention({
        mention,
        reference: input.response,
        referenceMap: responseMap,
        response: input.reference,
        responseMap: referenceMap,
      }),
    ),
  );

  return {
    f1: f1({ precision, recall }),
    precision,
    recall,
  };
}

function bCubedMention(input: {
  readonly mention: Mention;
  readonly reference: readonly Cluster[];
  readonly referenceMap: Readonly<Record<string, number>>;
  readonly response: readonly Cluster[];
  readonly responseMap: Readonly<Record<string, number>>;
}): number {
  const responseCluster = clusterFor({
    clusters: input.response,
    key: input.responseMap[input.mention.key],
  });
  const referenceCluster = clusterFor({
    clusters: input.reference,
    key: input.referenceMap[input.mention.key],
  });

  return responseCluster === undefined || referenceCluster === undefined
    ? 0
    : ratio({
        denominator: responseCluster.length,
        numerator: intersectionSize(responseCluster, referenceCluster),
      });
}

function ceafPhi4Prf(input: {
  readonly reference: readonly Cluster[];
  readonly response: readonly Cluster[];
}): Prf {
  const similarity = ceafSimilarity(input);
  const precision = ratio({
    denominator: input.response.length,
    numerator: similarity,
  });
  const recall = ratio({
    denominator: input.reference.length,
    numerator: similarity,
  });

  return {
    f1: f1({ precision, recall }),
    precision,
    recall,
  };
}

function ceafSimilarity(input: {
  readonly reference: readonly Cluster[];
  readonly response: readonly Cluster[];
}): number {
  const rows = input.response.length <= input.reference.length ? input.response : input.reference;
  const columns =
    input.response.length <= input.reference.length ? input.reference : input.response;
  const weights = rows.map((row) => columns.map((column) => phi4(row, column)));

  return maximumBipartiteWeight(weights);
}

function phi4(left: Cluster, right: Cluster): number {
  return ratio({
    denominator: left.length + right.length,
    numerator: 2 * intersectionSize(left, right),
  });
}

function maximumBipartiteWeight(weights: readonly (readonly number[])[]): number {
  if (weights.length === 0 || weights[0]?.length === 0) {
    return 0;
  }

  return sort(
    (left, right) =>
      right.weight - left.weight ||
      left.rowIndex - right.rowIndex ||
      left.columnIndex - right.columnIndex,
    weights.flatMap((row, rowIndex) =>
      row.map((weight, columnIndex) => ({
        columnIndex,
        rowIndex,
        weight,
      })),
    ),
  ).reduce(
    (state, pair) =>
      state.rows.includes(pair.rowIndex) || state.columns.includes(pair.columnIndex)
        ? state
        : {
            columns: [...state.columns, pair.columnIndex],
            rows: [...state.rows, pair.rowIndex],
            total: state.total + pair.weight,
          },
    {
      columns: [] as readonly number[],
      rows: [] as readonly number[],
      total: 0,
    },
  ).total;
}

function sumMetrics(metrics: readonly A15CorefMetrics[]): A15CorefMetrics {
  const engineClusters = sumNumbers(metrics.map((item) => item.clusters.engine));
  const goldClusters = sumNumbers(metrics.map((item) => item.clusters.gold));
  const engineMentions = sumNumbers(metrics.map((item) => item.mentions.engine));
  const goldMentions = sumNumbers(metrics.map((item) => item.mentions.gold));
  const exactMentions = sumNumbers(metrics.map((item) => item.mentions.exactMatches));
  const confidentWrong = sumNumbers(metrics.map((item) => item.confidentWrongLinks));
  const muc = sumPrf(metrics.map((item) => item.conll.metrics.muc));
  const bCubed = sumPrf(metrics.map((item) => item.conll.metrics.bCubed));
  const ceafPhi4 = sumPrf(metrics.map((item) => item.conll.metrics.ceafPhi4));

  return {
    clusters: {
      engine: engineClusters,
      gold: goldClusters,
    },
    conll: {
      f1: average([muc.f1, bCubed.f1, ceafPhi4.f1]),
      metrics: {
        bCubed,
        ceafPhi4,
        muc,
      },
    },
    confidentWrongLinks: confidentWrong,
    mentions: {
      engine: engineMentions,
      exactMatches: exactMentions,
      gold: goldMentions,
      precision: ratio({
        denominator: engineMentions,
        numerator: exactMentions,
      }),
      recall: ratio({
        denominator: goldMentions,
        numerator: exactMentions,
      }),
    },
  };
}

function sumPrf(values: readonly Prf[]): Prf {
  return {
    f1: average(values.map((value) => value.f1)),
    precision: average(values.map((value) => value.precision)),
    recall: average(values.map((value) => value.recall)),
  };
}

function recommendation(engines: readonly A15CorefEngineReport[]): A15CorefRecommendation | null {
  const [best] = [...engines].sort(
    (left, right) =>
      right.metrics.conll.f1 - left.metrics.conll.f1 ||
      left.metrics.confidentWrongLinks - right.metrics.confidentWrongLinks ||
      left.backend.localeCompare(right.backend),
  );

  return best === undefined
    ? null
    : {
        backend: best.backend,
        reason: `${best.backend} has the highest CoNLL-F1 (${best.metrics.conll.f1.toFixed(4)}) with ${String(best.metrics.confidentWrongLinks)} confident-wrong link(s).`,
      };
}

function goldSummary(documents: readonly A15GoldDocument[]): A15GoldSummary {
  return {
    clusters: sumNumbers(documents.map((document) => document.clusters.length)),
    documents: documents.length,
    mentions: sumNumbers(documents.map((document) => document.clusters.flat().length)),
  };
}

function clusterMap(clusters: readonly Cluster[]): Readonly<Record<string, number>> {
  return clusters.reduce<Readonly<Record<string, number>>>(
    (map, cluster, index) => ({
      ...map,
      ...Object.fromEntries(cluster.map((mention) => [mention.key, index])),
    }),
    {},
  );
}

function clusterFor(input: {
  readonly clusters: readonly Cluster[];
  readonly key: number | undefined;
}): Cluster | undefined {
  return input.key === undefined ? undefined : input.clusters[input.key];
}

function intersectionSize(left: Cluster, right: Cluster): number {
  const rightKeys = new Set(right.map((mention) => mention.key));

  return left.filter((mention) => rightKeys.has(mention.key)).length;
}

function mentionCount(clusters: readonly Cluster[]): number {
  return clusters.flat().length;
}

function mentionKey(mention: Pick<Mention, "end" | "start">): string {
  return `${String(mention.start)}:${String(mention.end)}`;
}

function confidenceAttr(mention: RawCorefMention): number | undefined {
  return mention.confidence === undefined ||
    !Number.isFinite(mention.confidence) ||
    mention.confidence < 0 ||
    mention.confidence > 1
    ? undefined
    : mention.confidence;
}

function f1(input: { readonly precision: number; readonly recall: number }): number {
  return input.precision + input.recall === 0
    ? 0
    : (2 * input.precision * input.recall) / (input.precision + input.recall);
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : sumNumbers(values) / values.length;
}

function sumNumbers(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}

function ratio(input: { readonly denominator: number; readonly numerator: number }): number {
  return input.denominator === 0 ? 0 : input.numerator / input.denominator;
}

function goldFile(value: unknown): A15GoldFile {
  if (!isRecord(value) || !Array.isArray(value["documents"])) {
    throw new Error("A1.5 coref gold file must contain a documents array.");
  }

  return {
    documents: value["documents"].map(goldDocument),
  };
}

function goldDocument(value: unknown): A15GoldDocument {
  if (!isRecord(value) || typeof value["docId"] !== "string" || typeof value["text"] !== "string") {
    throw new Error("A1.5 coref gold document must include docId and text.");
  }

  if (!Array.isArray(value["clusters"])) {
    throw new Error(`A1.5 coref gold document ${value["docId"]} must include clusters.`);
  }

  return {
    clusters: value["clusters"].map(goldCluster),
    docId: value["docId"],
    text: value["text"],
  };
}

function goldCluster(value: unknown): readonly GoldMention[] {
  if (!Array.isArray(value)) {
    throw new Error("A1.5 coref gold clusters must be arrays.");
  }

  return value.map(goldMention);
}

function goldMention(value: unknown): GoldMention {
  if (
    !isRecord(value) ||
    typeof value["start"] !== "number" ||
    typeof value["end"] !== "number" ||
    typeof value["text"] !== "string"
  ) {
    throw new Error("A1.5 coref gold mentions must include start, end, and text.");
  }

  return {
    end: value["end"],
    start: value["start"],
    text: value["text"],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
