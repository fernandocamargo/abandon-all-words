import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import type { Span } from "@aaw/prose-ast/v1/index";

import type {
  RawLinguisticsDiagnostic,
  RawLinguisticsDocument,
  RawLinguisticsSentence,
  RawLinguisticsToken,
} from "./types.js";

export const specNormalizerCacheSchemaVersion = "aaw/spec-register-normalizer-cache/v0" as const;

export type SpecNormalizerCache = {
  readonly entries: readonly SpecNormalizerCacheEntry[];
  readonly model: SpecNormalizerModel;
  readonly schemaVersion: typeof specNormalizerCacheSchemaVersion;
};

export type SpecNormalizerCacheEntry = {
  readonly inputHash: string;
  readonly normalizedText: string;
  readonly originalText: string;
  readonly reviewed: boolean;
};

export type SpecNormalizerModel = {
  readonly name: string;
  readonly parameters: Readonly<Record<string, string | number>>;
  readonly prompt: string;
  readonly provider: string;
};

export type SpecNormalizerApplication =
  | {
      readonly insertedTokenCount: 0;
      readonly kind: "raw";
      readonly normalizedText: string;
      readonly originalText: string;
    }
  | {
      readonly entry: SpecNormalizerCacheEntry;
      readonly insertedTokenCount: number;
      readonly kind: "normalized";
      readonly normalizedText: string;
      readonly originalText: string;
    }
  | {
      readonly diagnostic: RawLinguisticsDiagnostic;
      readonly insertedTokenCount: 0;
      readonly kind: "fallback";
      readonly normalizedText: string;
      readonly originalText: string;
    };

export type SpecNormalizerReport = {
  readonly appliedSentences: number;
  readonly cacheEntries: number;
  readonly cachePath: string;
  readonly fallbackSentences: number;
  readonly insertedTokens: number;
  readonly model: SpecNormalizerModel | null;
};

type TextPart = {
  readonly span: Span;
  readonly text: string;
};

type TokenAlignment = {
  readonly diagnostic: RawLinguisticsDiagnostic | undefined;
  readonly span: Span;
};

type AlignmentState = {
  readonly alignments: readonly TokenAlignment[];
  readonly originalIndex: number;
};

const hashPrefix = "sha256:";

export async function loadSpecNormalizerCache(input: {
  readonly cachePath?: string | undefined;
  readonly goldDir: string;
}): Promise<{
  readonly cache: SpecNormalizerCache | null;
  readonly cachePath: string;
}> {
  const cachePath = input.cachePath ?? defaultSpecNormalizerCachePath(input.goldDir);
  const resolvedCachePath = resolve(cachePath);

  try {
    return {
      cache: parseCache(await readFile(resolvedCachePath, "utf8")),
      cachePath,
    };
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return {
        cache: null,
        cachePath,
      };
    }

    throw error;
  }
}

export function defaultSpecNormalizerCachePath(goldDir: string): string {
  return join(dirname(resolve(goldDir)), "normalizer", "spec-register.normalizations.json");
}

export function specNormalizerInputHash(text: string): string {
  return `${hashPrefix}${createHash("sha256").update(text).digest("hex")}`;
}

export function specNormalizerApplication(input: {
  readonly cache: SpecNormalizerCache | null;
  readonly text: string;
  readonly tier: string;
}): SpecNormalizerApplication {
  if (input.tier !== "spec-register" || input.cache === null) {
    return rawApplication(input.text);
  }

  const inputHash = specNormalizerInputHash(input.text);
  const entry = input.cache.entries.find((item) => item.inputHash === inputHash);

  if (entry === undefined) {
    return rawApplication(input.text);
  }

  if (entry.originalText !== input.text || !entry.reviewed) {
    return fallbackApplication({
      code: "normalizer.cache-unreviewed-or-stale",
      message: `Spec-register normalization cache entry ${inputHash} is stale or unreviewed; using raw parse.`,
      text: input.text,
    });
  }

  const alignment = alignParts({
    normalizedText: entry.normalizedText,
    originalText: input.text,
  });

  return alignment === undefined
    ? fallbackApplication({
        code: "normalizer.alignment-failed",
        message: `Spec-register normalization cache entry ${inputHash} cannot be aligned faithfully; using raw parse.`,
        text: input.text,
      })
    : {
        entry,
        insertedTokenCount: alignment.alignments.filter(
          (item) => item.diagnostic?.code === "normalizer.inserted-token",
        ).length,
        kind: "normalized",
        normalizedText: entry.normalizedText,
        originalText: input.text,
      };
}

export function projectNormalizedDocument(input: {
  readonly application: SpecNormalizerApplication;
  readonly document: RawLinguisticsDocument;
}): RawLinguisticsDocument {
  if (input.application.kind === "raw") {
    return input.document;
  }

  if (input.application.kind === "fallback") {
    const { diagnostic } = input.application;

    return {
      ...input.document,
      raw: {
        ...input.document.raw,
        sentences: input.document.raw.sentences.map((sentence) => ({
          ...sentence,
          diagnostics: [...sentence.diagnostics, diagnostic],
        })),
      },
    };
  }

  return {
    ...input.document,
    raw: {
      ...input.document.raw,
      sentences: input.document.raw.sentences.map((sentence) =>
        projectSentence({
          normalizedText: input.application.normalizedText,
          originalText: input.application.originalText,
          sentence,
        }),
      ),
    },
  };
}

export function specNormalizerReport(input: {
  readonly applications: readonly SpecNormalizerApplication[];
  readonly cache: SpecNormalizerCache | null;
  readonly cachePath: string;
}): SpecNormalizerReport {
  return {
    appliedSentences: input.applications.filter((item) => item.kind === "normalized").length,
    cacheEntries: input.cache?.entries.length ?? 0,
    cachePath: input.cachePath,
    fallbackSentences: input.applications.filter((item) => item.kind === "fallback").length,
    insertedTokens: input.applications.reduce(
      (sum, application) => sum + application.insertedTokenCount,
      0,
    ),
    model: input.cache?.model ?? null,
  };
}

function rawApplication(text: string): SpecNormalizerApplication {
  return {
    insertedTokenCount: 0,
    kind: "raw",
    normalizedText: text,
    originalText: text,
  };
}

function fallbackApplication(input: {
  readonly code: string;
  readonly message: string;
  readonly text: string;
}): SpecNormalizerApplication {
  return {
    diagnostic: {
      code: input.code,
      message: input.message,
      severity: "warn",
    },
    insertedTokenCount: 0,
    kind: "fallback",
    normalizedText: input.text,
    originalText: input.text,
  };
}

function projectSentence(input: {
  readonly normalizedText: string;
  readonly originalText: string;
  readonly sentence: RawLinguisticsSentence;
}): RawLinguisticsSentence {
  const alignment = alignTokens({
    originalText: input.originalText,
    tokens: input.sentence.tokens,
  });

  return alignment === undefined
    ? {
        ...input.sentence,
        diagnostics: [
          ...input.sentence.diagnostics,
          {
            code: "normalizer.worker-token-alignment-failed",
            message: `Raw worker tokens for "${input.normalizedText}" cannot be aligned faithfully; normalized tokens are flagged.`,
            severity: "warn",
          },
        ],
        text: input.originalText,
        tokens: input.sentence.tokens.map((token) => ({
          ...token,
          diagnostics: [
            ...(token.diagnostics ?? []),
            {
              code: "normalizer.worker-token-alignment-failed",
              message: `Token "${token.text}" came from an unaligned normalization.`,
              severity: "warn",
            },
          ],
        })),
      }
    : {
        ...input.sentence,
        text: input.originalText,
        tokens: input.sentence.tokens.map((token, index) =>
          projectToken({
            alignment: alignment[index],
            token,
          }),
        ),
      };
}

function projectToken(input: {
  readonly alignment: TokenAlignment | undefined;
  readonly token: RawLinguisticsToken;
}): RawLinguisticsToken {
  if (input.alignment === undefined) {
    return {
      ...input.token,
      diagnostics: [
        ...(input.token.diagnostics ?? []),
        {
          code: "normalizer.token-alignment-missing",
          message: `No source alignment was available for token "${input.token.text}".`,
          severity: "warn",
        },
      ],
    };
  }

  return {
    ...input.token,
    ...(input.alignment.diagnostic === undefined
      ? {}
      : { diagnostics: [...(input.token.diagnostics ?? []), input.alignment.diagnostic] }),
    span: input.alignment.span,
  };
}

function alignTokens(input: {
  readonly originalText: string;
  readonly tokens: readonly RawLinguisticsToken[];
}): readonly TokenAlignment[] | undefined {
  return alignTokenTexts({
    normalizedParts: input.tokens.map((token) => ({ span: token.span, text: token.text })),
    originalText: input.originalText,
  })?.alignments;
}

function alignParts(input: {
  readonly normalizedText: string;
  readonly originalText: string;
}): AlignmentState | undefined {
  return alignTokenTexts({
    normalizedParts: parts(input.normalizedText),
    originalText: input.originalText,
  });
}

function alignTokenTexts(input: {
  readonly normalizedParts: readonly TextPart[];
  readonly originalText: string;
}): AlignmentState | undefined {
  const originalParts = parts(input.originalText);
  const initial: AlignmentState = {
    alignments: [],
    originalIndex: 0,
  };
  const result = input.normalizedParts.reduce<AlignmentState | undefined>(
    (state, normalized) =>
      state === undefined
        ? undefined
        : alignToken({
            normalized,
            originalParts,
            state,
          }),
    initial,
  );

  return result?.originalIndex === originalParts.length ? result : undefined;
}

function alignToken(input: {
  readonly normalized: TextPart;
  readonly originalParts: readonly TextPart[];
  readonly state: AlignmentState;
}): AlignmentState | undefined {
  const original = input.originalParts[input.state.originalIndex];

  if (original?.text === input.normalized.text) {
    return {
      alignments: [
        ...input.state.alignments,
        {
          diagnostic: undefined,
          span: original.span,
        },
      ],
      originalIndex: input.state.originalIndex + 1,
    };
  }

  if (input.originalParts.some((part) => part.text === input.normalized.text)) {
    return undefined;
  }

  const anchor = original?.span.start ?? input.originalParts.at(-1)?.span.end ?? 0;

  return {
    alignments: [
      ...input.state.alignments,
      {
        diagnostic: {
          code: "normalizer.inserted-token",
          message: `Inserted normalization token "${input.normalized.text}" has no original source span.`,
          severity: "warn",
          span: {
            end: anchor,
            start: anchor,
          },
        },
        span: {
          end: anchor,
          start: anchor,
        },
      },
    ],
    originalIndex: input.state.originalIndex,
  };
}

function parts(text: string): readonly TextPart[] {
  return Array.from(text.matchAll(/\w+|[^\w\s]/gu)).map((match) => ({
    span: {
      end: match.index + match[0].length,
      start: match.index,
    },
    text: match[0],
  }));
}

function parseCache(content: string): SpecNormalizerCache {
  const value = JSON.parse(content);

  if (!isRecord(value) || value["schemaVersion"] !== specNormalizerCacheSchemaVersion) {
    throw new Error("Spec-register normalizer cache has an unknown schemaVersion.");
  }

  if (!isModel(value["model"]) || !Array.isArray(value["entries"])) {
    throw new Error("Spec-register normalizer cache is missing model or entries.");
  }

  const entries = value["entries"].map(cacheEntry);

  return {
    entries,
    model: value["model"],
    schemaVersion: specNormalizerCacheSchemaVersion,
  };
}

function cacheEntry(value: unknown): SpecNormalizerCacheEntry {
  if (!isRecord(value)) {
    throw new Error("Spec-register normalizer cache entry must be an object.");
  }

  const { inputHash, normalizedText, originalText, reviewed } = value;

  if (
    typeof inputHash !== "string" ||
    typeof normalizedText !== "string" ||
    typeof originalText !== "string" ||
    typeof reviewed !== "boolean"
  ) {
    throw new Error("Spec-register normalizer cache entry has invalid fields.");
  }

  return {
    inputHash,
    normalizedText,
    originalText,
    reviewed,
  };
}

function isModel(value: unknown): value is SpecNormalizerModel {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    isParameterRecord(value["parameters"]) &&
    typeof value["prompt"] === "string" &&
    typeof value["provider"] === "string"
  );
}

function isParameterRecord(value: unknown): value is Readonly<Record<string, string | number>> {
  return (
    isRecord(value) &&
    Object.values(value).every((item) => typeof item === "string" || typeof item === "number")
  );
}

function isMissingFile(error: unknown): boolean {
  return (
    isRecord(error) &&
    "code" in error &&
    typeof error["code"] === "string" &&
    error["code"] === "ENOENT"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
