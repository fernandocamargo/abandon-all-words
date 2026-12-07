import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { sortBy } from "ramda";

import { main } from "@aaw/cli";
import type { Document, Node } from "@aaw/prose-ast/v1/index";

void test("prose-ast parse writes stub prose-ast/v1 JSON for markdown specs", async () => {
  const fixture = fileURLToPath(new URL("../../fixtures/a0", import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), "aaw-prose-ast-a0-"));
  const stdout = writable();
  const stderr = writable();

  try {
    const code = await main(["parse", fixture, "--out", outDir, "--concurrency", "2"], {
      stderr,
      stdout,
    });
    const output = await readFile(join(outDir, "spec.prose-ast.json"), "utf8");
    const ast = JSON.parse(output) as Document;

    assert.equal(code, 0);
    assert.equal(stderr.value(), "");
    assert.equal(stdout.value(), "wrote 1 prose-ast/v1 document(s)\n");
    assert.equal(ast.schemaVersion, "prose-ast/v1");
    assert.equal(ast.source.path, "spec.md");
    assert.deepEqual(
      ast.root.edges.map((item) => item.node.text),
      ["Open Reports.", "Open Experiments.", "Save it."],
    );
  } finally {
    await rm(outDir, { force: true, recursive: true });
  }
});

void test("prose-ast linguistics writes deterministic raw tool JSON through the worker pool", async () => {
  const fixture = fileURLToPath(new URL("../../fixtures/a1", import.meta.url));
  const worker = fileURLToPath(new URL("../../tools/linguistics/worker.py", import.meta.url));
  const firstOutDir = await mkdtemp(join(tmpdir(), "aaw-linguistics-first-"));
  const secondOutDir = await mkdtemp(join(tmpdir(), "aaw-linguistics-second-"));
  const stdout = writable();
  const stderr = writable();

  try {
    const firstCode = await main(
      [
        "linguistics",
        fixture,
        "--out",
        firstOutDir,
        "--concurrency",
        "2",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--backend",
        "--tool-arg",
        "fixture",
      ],
      {
        stderr,
        stdout,
      },
    );
    const secondCode = await main(
      [
        "linguistics",
        fixture,
        "--out",
        secondOutDir,
        "--concurrency",
        "2",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--backend",
        "--tool-arg",
        "fixture",
      ],
      {
        stderr,
        stdout,
      },
    );
    const firstOutput = await outputBytes(firstOutDir);
    const secondOutput = await outputBytes(secondOutDir);
    const raw = JSON.parse(firstOutput[0] ?? "") as {
      readonly raw: {
        readonly sentences: readonly {
          readonly constituency: { readonly parse: string };
          readonly tokens: readonly { readonly deprel: string; readonly text: string }[];
        }[];
        readonly tool: { readonly backend: string };
      };
      readonly schemaVersion: string;
    };

    assert.equal(firstCode, 0);
    assert.equal(secondCode, 0);
    assert.equal(stderr.value(), "");
    assert.equal(
      stdout.value(),
      "wrote 2 linguistics/raw document(s)\nwrote 2 linguistics/raw document(s)\n",
    );
    assert.deepEqual(firstOutput, secondOutput);
    assert.equal(raw.schemaVersion, "linguistics/raw-document/v0");
    assert.equal(raw.raw.tool.backend, "fixture");
    assert.equal(raw.raw.sentences[0]?.constituency.parse.startsWith("(S "), true);
    assert.equal(raw.raw.sentences[0]?.tokens[0]?.deprel, "root");
  } finally {
    await Promise.all([
      rm(firstOutDir, { force: true, recursive: true }),
      rm(secondOutDir, { force: true, recursive: true }),
    ]);
  }
});

void test("real spaCy+benepar sample conforms to the raw linguistics shape", async () => {
  const fixture = fileURLToPath(new URL("../../fixtures/a1-real-output", import.meta.url));
  const samples = await Promise.all(
    ["flows.linguistics.raw.json", "tables.linguistics.raw.json"].map(async (file) =>
      realSample(await readFile(join(fixture, file), "utf8")),
    ),
  );
  const rawBatches = samples.map((sample) => sample.raw);
  const sentences = rawBatches.flatMap((batch) => batch.sentences);
  const tokens = sentences.flatMap((sentence) => sentence.tokens);

  assert.deepEqual(
    samples.map((sample) => sample.schemaVersion),
    ["linguistics/raw-document/v0", "linguistics/raw-document/v0"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.schemaVersion),
    ["linguistics/raw/v0", "linguistics/raw/v0"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.backend),
    ["spacy-benepar", "spacy-benepar"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.versions.spacy),
    ["3.8.7", "3.8.7"],
  );
  assert.equal(
    sentences.every((sentence) => sentence.constituency.parse.startsWith("(")),
    true,
  );
  assert.equal(
    sentences.some((sentence) => sentence.constituency.parse.includes("(TOK ")),
    false,
  );
  assert.equal(
    tokens.every((token) => token.text.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.pos.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.tag.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.lemma.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.deprel.length > 0),
    true,
  );
  assert.equal(
    tokens.some((token) => typeof token.head === "number"),
    true,
  );
  assert.equal(
    tokens.some((token) => Object.keys(token.morph).length > 0),
    true,
  );
  assert.equal(
    sentences.every((sentence) =>
      sentence.tokens.every(
        (token) => sentence.text.slice(token.span.start, token.span.end) === token.text,
      ),
    ),
    true,
  );
});

void test("real Stanza sample conforms to the dependency-only raw linguistics shape", async () => {
  const fixture = fileURLToPath(new URL("../../fixtures/a1-real-output", import.meta.url));
  const samples = await Promise.all(
    ["flows.stanza.linguistics.raw.json", "tables.stanza.linguistics.raw.json"].map(async (file) =>
      stanzaRealSample(await readFile(join(fixture, file), "utf8")),
    ),
  );
  const rawBatches = samples.map((sample) => sample.raw);
  const sentences = rawBatches.flatMap((batch) => batch.sentences);
  const tokens = sentences.flatMap((sentence) => sentence.tokens);

  assert.deepEqual(
    samples.map((sample) => sample.schemaVersion),
    ["linguistics/raw-document/v0", "linguistics/raw-document/v0"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.schemaVersion),
    ["linguistics/raw/v0", "linguistics/raw/v0"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.backend),
    ["stanza", "stanza"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.versions.stanza),
    ["1.10.1", "1.10.1"],
  );
  assert.equal(
    sentences.every((sentence) => sentence.constituency === null),
    true,
  );
  assert.equal(
    tokens.every((token) => token.text.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.pos.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.tag.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.lemma.length > 0),
    true,
  );
  assert.equal(
    tokens.every((token) => token.deprel.length > 0),
    true,
  );
  assert.equal(
    tokens.some((token) => token.deprel === "nsubj"),
    true,
  );
  assert.equal(
    tokens.some((token) => token.deprel === "obj"),
    true,
  );
  assert.equal(
    tokens.some((token) => typeof token.head === "number"),
    true,
  );
  assert.equal(
    tokens.some((token) => Object.keys(token.morph).length > 0),
    true,
  );
  assert.equal(
    sentences.every((sentence) =>
      sentence.tokens.every(
        (token) => sentence.text.slice(token.span.start, token.span.end) === token.text,
      ),
    ),
    true,
  );
});

void test("real Stanza+benepar sample conforms to the default hybrid raw linguistics shape", async () => {
  const fixture = fileURLToPath(new URL("../../fixtures/a1-real-output", import.meta.url));
  const samples = await Promise.all(
    ["flows.stanza-benepar.linguistics.raw.json", "tables.stanza-benepar.linguistics.raw.json"].map(
      async (file) => stanzaBeneparRealSample(await readFile(join(fixture, file), "utf8")),
    ),
  );
  const rawBatches = samples.map((sample) => sample.raw);
  const sentences = rawBatches.flatMap((batch) => batch.sentences);
  const tokens = sentences.flatMap((sentence) => sentence.tokens);

  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.backend),
    ["stanza-benepar", "stanza-benepar"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.versions.stanza),
    ["1.10.1", "1.10.1"],
  );
  assert.deepEqual(
    rawBatches.map((batch) => batch.tool.versions.benepar),
    ["0.2.0", "0.2.0"],
  );
  assert.equal(
    sentences.every((sentence) => sentence.constituency.parse.startsWith("(")),
    true,
  );
  assert.equal(
    sentences.every((sentence) => !sentence.constituency.parse.includes("(TOK ")),
    true,
  );
  assert.equal(
    tokens.some((token) => token.deprel === "amod"),
    true,
  );
  assert.equal(
    tokens.some((token) => token.deprel === "obj"),
    true,
  );
  assert.equal(
    tokens.every((token) => token.pos.length > 0 && token.lemma.length > 0),
    true,
  );
  assert.equal(
    sentences.every((sentence) =>
      sentence.tokens.every(
        (token) => sentence.text.slice(token.span.start, token.span.end) === token.text,
      ),
    ),
    true,
  );
});

void test("prose-ast evaluate-a1 reports real confident-wrong from gold-blind output", async () => {
  const worker = fileURLToPath(new URL("../../tools/linguistics/worker.py", import.meta.url));
  const goldDir = await mkdtemp(join(tmpdir(), "aaw-a1-gold-"));
  const outFile = join(await mkdtemp(join(tmpdir(), "aaw-a1-eval-")), "summary.json");
  const stdout = writable();
  const stderr = writable();

  try {
    await writeTinyA1Gold(goldDir);

    const code = await main(
      [
        "evaluate-a1",
        goldDir,
        "--out",
        outFile,
        "--concurrency",
        "2",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--backend",
        "--tool-arg",
        "fixture",
      ],
      {
        stderr,
        stdout,
      },
    );
    const report = JSON.parse(await readFile(outFile, "utf8")) as {
      readonly sentences: readonly unknown[];
      readonly tiers: readonly {
        readonly accuracy: number;
        readonly confidentWrongTokens: number;
        readonly modes: {
          readonly schemeNormalized: {
            readonly attributes: {
              readonly upos: {
                readonly accuracy: number;
              };
            };
            readonly accuracy: number;
          };
          readonly strict: {
            readonly attributes: {
              readonly upos: {
                readonly accuracy: number;
              };
            };
            readonly accuracy: number;
          };
        };
        readonly tier: string;
      }[];
      readonly totals: {
        readonly confidentWrongTokens: number;
        readonly constituencyConfusion: {
          readonly enginePhraseNodes: number;
          readonly exactMatches: number;
          readonly labelOnly: {
            readonly count: number;
            readonly topPairs: readonly {
              readonly count: number;
              readonly engine: string;
              readonly gold: string;
            }[];
          };
          readonly matchRate: number;
          readonly misses: number;
          readonly structural: {
            readonly engineSpansWithoutGold: number;
            readonly goldSpansWithoutEngine: number;
          };
        };
        readonly dependencyConfusion: {
          readonly deprel: {
            readonly mismatches: number;
            readonly topPairs: readonly {
              readonly count: number;
              readonly engine: string;
              readonly gold: string;
            }[];
          };
          readonly head: {
            readonly deprelMismatchCooccurrence: {
              readonly count: number;
            };
            readonly mismatches: number;
            readonly topHeadUposPairs: readonly {
              readonly count: number;
              readonly engineHeadUpos: string;
              readonly goldHeadUpos: string;
            }[];
          };
        };
        readonly goldTokens: number;
        readonly matchedTokens: number;
        readonly modes: {
          readonly schemeNormalized: {
            readonly attributes: {
              readonly upos: {
                readonly matchedTokens: number;
              };
            };
            readonly matchedTokens: number;
          };
          readonly strict: {
            readonly attributes: {
              readonly upos: {
                readonly matchedTokens: number;
              };
            };
            readonly matchedTokens: number;
          };
        };
      };
    };

    assert.equal(code, 0);
    assert.equal(stderr.value(), "");
    assert.equal(stdout.value(), "evaluated 4 A1 sentence(s); confident-wrong tokens: 2\n");
    assert.equal(report.sentences.length, 4);
    assert.deepEqual(
      report.tiers.map((tier) => [
        tier.tier,
        tier.accuracy,
        tier.modes.strict.accuracy,
        tier.modes.schemeNormalized.accuracy,
        tier.modes.strict.attributes.upos.accuracy,
        tier.confidentWrongTokens,
      ]),
      [
        ["hybrid", 1, 1, 1, 1, 0],
        ["imperative", 1, 1, 1, 1, 0],
        ["spec-register", 0.5, 0.5, 1, 1, 1],
        ["ungrammatical", 0.5, 0.5, 0.5, 1, 1],
      ],
    );
    assert.equal(report.totals.confidentWrongTokens, 2);
    assert.equal(report.totals.goldTokens, 8);
    assert.equal(report.totals.matchedTokens, 6);
    assert.equal(report.totals.modes.strict.matchedTokens, 6);
    assert.equal(report.totals.modes.schemeNormalized.matchedTokens, 7);
    assert.equal(report.totals.modes.strict.attributes.upos.matchedTokens, 8);
    assert.equal(report.totals.modes.schemeNormalized.attributes.upos.matchedTokens, 8);
    assert.equal(report.totals.constituencyConfusion.enginePhraseNodes, 4);
    assert.equal(report.totals.constituencyConfusion.exactMatches, 4);
    assert.equal(report.totals.constituencyConfusion.matchRate, 1);
    assert.equal(report.totals.constituencyConfusion.misses, 0);
    assert.equal(report.totals.constituencyConfusion.labelOnly.count, 0);
    assert.deepEqual(report.totals.constituencyConfusion.labelOnly.topPairs, []);
    assert.equal(report.totals.constituencyConfusion.structural.engineSpansWithoutGold, 0);
    assert.equal(report.totals.constituencyConfusion.structural.goldSpansWithoutEngine, 0);
    assert.equal(report.totals.dependencyConfusion.deprel.mismatches, 1);
    assert.deepEqual(report.totals.dependencyConfusion.deprel.topPairs[0], {
      count: 1,
      engine: "root",
      gold: "obj",
      share: 1,
    });
    assert.equal(report.totals.dependencyConfusion.head.mismatches, 1);
    assert.equal(report.totals.dependencyConfusion.head.deprelMismatchCooccurrence.count, 1);
    assert.deepEqual(report.totals.dependencyConfusion.head.topHeadUposPairs[0], {
      count: 1,
      engineHeadUpos: "ROOT",
      goldHeadUpos: "PUNCT",
      share: 1,
    });
  } finally {
    await Promise.all([
      rm(goldDir, { force: true, recursive: true }),
      rm(dirname(outFile), { force: true, recursive: true }),
    ]);
  }
});

void test("prose-ast evaluate-a1 consumes frozen spec-register normalizer cache", async () => {
  const worker = fileURLToPath(new URL("../../tools/linguistics/worker.py", import.meta.url));
  const goldDir = await mkdtemp(join(tmpdir(), "aaw-a1-gold-"));
  const cacheDir = await mkdtemp(join(tmpdir(), "aaw-a1-normalizer-"));
  const cachePath = join(cacheDir, "spec-register.normalizations.json");
  const outFile = join(await mkdtemp(join(tmpdir(), "aaw-a1-eval-")), "summary.json");
  const stdout = writable();
  const stderr = writable();

  try {
    await writeTinyA1Gold(goldDir);
    await writeFile(
      cachePath,
      JSON.stringify(
        {
          entries: [
            {
              inputHash: specHash("Open."),
              normalizedText: "Open now.",
              originalText: "Open.",
              reviewed: true,
            },
          ],
          model: {
            name: "qwen2.5:7b-instruct-q4_K_M",
            parameters: {
              seed: 43,
              temperature: 0,
            },
            prompt: "spec-register-normalizer/v0",
            provider: "ollama",
          },
          schemaVersion: "aaw/spec-register-normalizer-cache/v0",
        },
        null,
        2,
      ),
    );

    const code = await main(
      [
        "evaluate-a1",
        goldDir,
        "--out",
        outFile,
        "--normalizer-cache",
        cachePath,
        "--concurrency",
        "2",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--backend",
        "--tool-arg",
        "fixture",
      ],
      {
        stderr,
        stdout,
      },
    );
    const report = JSON.parse(await readFile(outFile, "utf8")) as {
      readonly normalizer: {
        readonly appliedSentences: number;
        readonly cacheEntries: number;
        readonly fallbackSentences: number;
        readonly insertedTokens: number;
        readonly model: {
          readonly name: string;
          readonly provider: string;
        };
      };
      readonly sentences: readonly {
        readonly diagnosticCodes: readonly string[];
        readonly extraEngineTokens: number;
        readonly text: string;
        readonly tier: string;
      }[];
      readonly tiers: readonly {
        readonly confidentWrongTokens: number;
        readonly extraEngineTokens: number;
        readonly tier: string;
      }[];
      readonly totals: {
        readonly confidentWrongTokens: number;
      };
    };
    const specSentence = report.sentences.find((sentence) => sentence.tier === "spec-register");
    const specTier = report.tiers.find((tier) => tier.tier === "spec-register");

    assert.equal(code, 0);
    assert.equal(stderr.value(), "");
    assert.equal(stdout.value(), "evaluated 4 A1 sentence(s); confident-wrong tokens: 2\n");
    assert.equal(report.normalizer.appliedSentences, 1);
    assert.equal(report.normalizer.cacheEntries, 1);
    assert.equal(report.normalizer.fallbackSentences, 0);
    assert.equal(report.normalizer.insertedTokens, 1);
    assert.equal(report.normalizer.model.name, "qwen2.5:7b-instruct-q4_K_M");
    assert.equal(report.normalizer.model.provider, "ollama");
    assert.equal(report.totals.confidentWrongTokens, 2);
    assert.equal(specSentence?.text, "Open.");
    assert.equal(specSentence?.extraEngineTokens, 1);
    assert.equal(specSentence?.diagnosticCodes.includes("normalizer.inserted-token"), true);
    assert.equal(specTier?.confidentWrongTokens, 1);
    assert.equal(specTier?.extraEngineTokens, 1);
  } finally {
    await Promise.all([
      rm(cacheDir, { force: true, recursive: true }),
      rm(goldDir, { force: true, recursive: true }),
      rm(dirname(outFile), { force: true, recursive: true }),
    ]);
  }
});

void test("prose-ast evaluate-a1-coref thresholds confident-wrong coref links", async () => {
  const worker = fileURLToPath(new URL("../../tools/linguistics/coref_worker.py", import.meta.url));
  const goldFile = join(await mkdtemp(join(tmpdir(), "aaw-a15-coref-gold-")), "coref.json");
  const highOutFile = join(
    await mkdtemp(join(tmpdir(), "aaw-a15-coref-eval-high-")),
    "summary.json",
  );
  const lowOutFile = join(await mkdtemp(join(tmpdir(), "aaw-a15-coref-eval-low-")), "summary.json");
  const highStdout = writable();
  const highStderr = writable();
  const lowStdout = writable();
  const lowStderr = writable();

  try {
    await writeTinyCorefGold(goldFile);

    const highCode = await main(
      [
        "evaluate-a1-coref",
        goldFile,
        "--out",
        highOutFile,
        "--backend",
        "fixture",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--fixture-mode",
        "--tool-arg",
        "noisy-wrong-high",
      ],
      {
        stderr: highStderr,
        stdout: highStdout,
      },
    );
    const lowCode = await main(
      [
        "evaluate-a1-coref",
        goldFile,
        "--out",
        lowOutFile,
        "--backend",
        "fixture",
        "--tool-command",
        "python3",
        "--tool-arg",
        worker,
        "--tool-arg",
        "--fixture-mode",
        "--tool-arg",
        "wrong-low",
      ],
      {
        stderr: lowStderr,
        stdout: lowStdout,
      },
    );
    const highReport = JSON.parse(await readFile(highOutFile, "utf8")) as TinyCorefReport;
    const lowReport = JSON.parse(await readFile(lowOutFile, "utf8")) as TinyCorefReport;
    const [highEngine] = highReport.engines;
    const [lowEngine] = lowReport.engines;

    assert.equal(highCode, 0);
    assert.equal(lowCode, 0);
    assert.equal(highStderr.value(), "");
    assert.equal(lowStderr.value(), "");
    assert.equal(
      highStdout.value(),
      "evaluated 1 A1.5 coref document(s); engines: fixture=0.2500\n",
    );
    assert.equal(
      lowStdout.value(),
      "evaluated 1 A1.5 coref document(s); engines: fixture=0.2500\n",
    );
    assert.equal(highReport.confidenceThreshold, 0.9);
    assert.equal(highReport.goldSummary.documents, 1);
    assert.equal(highEngine?.backend, "fixture");
    assert.equal(highEngine?.deterministic, true);
    assert.equal(highEngine?.metrics.mentions.exactMatches, 1);
    assert.equal(highEngine?.metrics.confidentWrongLinks, 1);
    assert.equal(lowEngine?.metrics.mentions.exactMatches, 1);
    assert.equal(lowEngine?.metrics.confidentWrongLinks, 0);
    assert.equal(highReport.recommendation.backend, "fixture");
  } finally {
    await Promise.all([
      rm(dirname(goldFile), { force: true, recursive: true }),
      rm(dirname(highOutFile), { force: true, recursive: true }),
      rm(dirname(lowOutFile), { force: true, recursive: true }),
    ]);
  }
});

type TinyCorefReport = {
  readonly confidenceThreshold: number;
  readonly engines: readonly {
    readonly backend: string;
    readonly deterministic: boolean;
    readonly metrics: {
      readonly confidentWrongLinks: number;
      readonly mentions: {
        readonly exactMatches: number;
      };
    };
  }[];
  readonly goldSummary: {
    readonly documents: number;
  };
  readonly recommendation: {
    readonly backend: string;
  };
};

void test("prose-ast evaluate-a2 reports real confident-wrong from gold-blind verdicts", async () => {
  const fixture = fileURLToPath(
    new URL("../../fixtures/deep-grammar-fixture.mjs", import.meta.url),
  );
  const goldFile = join(await mkdtemp(join(tmpdir(), "aaw-a2-gold-")), "a2.json");
  const outFile = join(await mkdtemp(join(tmpdir(), "aaw-a2-eval-")), "summary.json");
  const stdout = writable();
  const stderr = writable();

  try {
    await writeTinyA2Gold(goldFile);

    const code = await main(
      [
        "evaluate-a2",
        goldFile,
        "--out",
        outFile,
        "--concurrency",
        "2",
        "--ace-command",
        process.execPath,
        "--ace-arg",
        fixture,
        "--erg",
        "fixture.dat",
      ],
      {
        stderr,
        stdout,
      },
    );
    const report = JSON.parse(await readFile(outFile, "utf8")) as {
      readonly sentences: readonly {
        readonly actual: string;
        readonly confidence: number;
        readonly diagnosticCodes: readonly string[];
        readonly engineActual: string;
        readonly expected: string;
        readonly node: {
          readonly attrs: {
            readonly grammaticality: string;
          };
          readonly provenance: string;
        };
      }[];
      readonly totals: {
        readonly accuracy: number;
        readonly confidentWrong: number;
        readonly exactMatches: number;
        readonly unknown: number;
        readonly unknownRate: number;
      };
      readonly tool: {
        readonly backend: string;
        readonly versions: {
          readonly ace: string;
          readonly erg: string;
        };
      };
    };

    assert.equal(code, 0);
    assert.equal(stderr.value(), "");
    assert.equal(stdout.value(), "evaluated 4 A2 sentence(s); confident-wrong: 1; unknown: 2\n");
    assert.equal(report.tool.backend, "erg-ace");
    assert.deepEqual(report.tool.versions, { ace: "0.9.34", erg: "2018" });
    assert.equal(report.totals.exactMatches, 1);
    assert.equal(report.totals.accuracy, 1 / 4);
    assert.equal(report.totals.unknown, 2);
    assert.equal(report.totals.unknownRate, 1 / 2);
    assert.equal(report.totals.confidentWrong, 1);
    assert.deepEqual(
      report.sentences.map((sentence) => [
        sentence.expected,
        sentence.actual,
        sentence.engineActual,
        sentence.confidence,
        sentence.node.attrs.grammaticality,
        sentence.node.provenance,
        sentence.diagnosticCodes,
      ]),
      [
        ["compliant", "compliant", "compliant", 1, "compliant", "deep-grammar", []],
        [
          "noncompliant",
          "unknown",
          "unknown",
          0.5,
          "unknown",
          "deep-grammar",
          ["deep-grammar.unknown"],
        ],
        [
          "compliant",
          "unknown",
          "unknown",
          0.5,
          "unknown",
          "deep-grammar",
          ["deep-grammar.unknown"],
        ],
        ["noncompliant", "compliant", "compliant", 1, "compliant", "deep-grammar", []],
      ],
    );
  } finally {
    await Promise.all([
      rm(dirname(goldFile), { force: true, recursive: true }),
      rm(dirname(outFile), { force: true, recursive: true }),
    ]);
  }
});

async function writeTinyA2Gold(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    JSON.stringify(
      {
        sentences: [
          tinyA2GoldSentence({
            grammaticality: "compliant",
            id: "a2-1",
            text: "The dog barked.",
          }),
          tinyA2GoldSentence({
            grammaticality: "noncompliant",
            id: "a2-2",
            text: "Dog the barked.",
          }),
          tinyA2GoldSentence({
            grammaticality: "compliant",
            id: "a2-3",
            text: "A coverage edge parses badly.",
          }),
          tinyA2GoldSentence({
            grammaticality: "noncompliant",
            id: "a2-4",
            text: "The dog barked.",
          }),
        ],
      },
      null,
      2,
    ),
  );
}

async function writeTinyCorefGold(path: string): Promise<void> {
  const text = "Alice met Bob. She smiled.";

  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    JSON.stringify(
      {
        documents: [
          {
            clusters: [
              [
                {
                  end: 5,
                  start: 0,
                  text: "Alice",
                },
                {
                  end: 18,
                  start: 15,
                  text: "She",
                },
              ],
            ],
            docId: "tiny-coref",
            text,
          },
        ],
        n: 1,
        schemaVersion: "prose-ast/v1",
        slice: "A1.5",
        tier: "coref",
      },
      null,
      2,
    ),
  );
}

function tinyA2GoldSentence(input: {
  readonly grammaticality: "compliant" | "noncompliant";
  readonly id: string;
  readonly text: string;
}): Record<string, string> {
  return {
    colaSource: "fixture",
    colaSplit: "fixture",
    grammaticality: input.grammaticality,
    id: input.id,
    text: input.text,
  };
}

async function outputBytes(dir: string): Promise<readonly string[]> {
  const files = await readdir(dir);
  const sorted = sortBy((file) => file, files);
  const nested = await Promise.all(sorted.map((file) => readFile(join(dir, file), "utf8")));

  return nested;
}

function realSample(content: string): RealRawDocument {
  return JSON.parse(content) as RealRawDocument;
}

function stanzaRealSample(content: string): RealStanzaRawDocument {
  return JSON.parse(content) as RealStanzaRawDocument;
}

function stanzaBeneparRealSample(content: string): RealStanzaBeneparRawDocument {
  return JSON.parse(content) as RealStanzaBeneparRawDocument;
}

async function writeTinyA1Gold(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await Promise.all(
    [
      ["a1-hybrid.json", "hybrid"],
      ["a1-imperative.json", "imperative"],
      ["a1-spec-register.json", "spec-register"],
      ["a1-ungrammatical.json", "ungrammatical"],
    ].map(async ([fileName, tier]) =>
      writeFile(
        join(dir, fileName ?? ""),
        JSON.stringify(
          {
            sentences: [tinyGoldSentence(tier ?? "")],
          },
          null,
          2,
        ),
      ),
    ),
  );
}

function tinyGoldSentence(tier: string): Node {
  return {
    id: `n-${tier}`,
    kind: "Sentence",
    text: "Open.",
    span: { start: 0, end: 5 },
    attrs: {
      cat: "S",
      level: "statement",
      sent_id: tier,
    },
    edges: [
      {
        rel: "child",
        node: {
          kind: "Phrase",
          text: "Open.",
          span: { start: 0, end: 5 },
          attrs: { cat: "S", level: "clause" },
          edges: [
            {
              rel: "child",
              node: tinyGoldToken({
                deprel: deprelForTinyGoldRoot(tier),
                head: tier === "ungrammatical" ? "t2" : null,
                id: "t1",
                lemma: "open",
                pos: "X",
                span: { start: 0, end: 4 },
                tag: "XX",
                text: "Open",
              }),
            },
            {
              rel: "child",
              node: tinyGoldToken({
                deprel: "punct",
                head: "t1",
                id: "t2",
                lemma: ".",
                pos: "PUNCT",
                span: { start: 4, end: 5 },
                tag: ".",
                text: ".",
              }),
            },
          ],
          diagnostics: [],
          confidence: 1,
          provenance: "grammar",
        },
      },
    ],
    diagnostics: [],
    confidence: 1,
    provenance: "grammar",
  };
}

function deprelForTinyGoldRoot(tier: string): string {
  return tier === "spec-register" ? "root:spec" : tier === "ungrammatical" ? "obj" : "root";
}

function specHash(text: string): string {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

function tinyGoldToken(input: {
  readonly deprel: string;
  readonly head: string | null;
  readonly id: string;
  readonly lemma: string;
  readonly pos: string;
  readonly span: { readonly end: number; readonly start: number };
  readonly tag: string;
  readonly text: string;
}): Node {
  return {
    id: input.id,
    kind: "Other",
    text: input.text,
    span: input.span,
    attrs: {
      deprel: input.deprel,
      head: input.head,
      lemma: input.lemma,
      level: "token",
      morph: {},
      pos: input.pos,
      role: deprelRole(input.deprel),
      tag: input.tag,
    },
    edges: [],
    diagnostics: [],
    confidence: 1,
    provenance: "grammar",
  };
}

function deprelRole(deprel: string): string {
  return deprel === "obj"
    ? "Object"
    : deprel === "root:spec" || deprel === "root"
      ? "Root"
      : "Dependent";
}

type RealRawDocument = {
  readonly raw: {
    readonly schemaVersion: string;
    readonly sentences: readonly {
      readonly constituency: {
        readonly parse: string;
      };
      readonly text: string;
      readonly tokens: readonly {
        readonly deprel: string;
        readonly head: number | null;
        readonly lemma: string;
        readonly morph: Record<string, string>;
        readonly pos: string;
        readonly span: {
          readonly end: number;
          readonly start: number;
        };
        readonly tag: string;
        readonly text: string;
      }[];
    }[];
    readonly tool: {
      readonly backend: string;
      readonly versions: {
        readonly spacy: string;
      };
    };
  };
  readonly schemaVersion: string;
};

type RealStanzaRawDocument = {
  readonly raw: {
    readonly schemaVersion: string;
    readonly sentences: readonly {
      readonly constituency: null;
      readonly text: string;
      readonly tokens: readonly {
        readonly deprel: string;
        readonly head: number | null;
        readonly lemma: string;
        readonly morph: Record<string, string>;
        readonly pos: string;
        readonly span: {
          readonly end: number;
          readonly start: number;
        };
        readonly tag: string;
        readonly text: string;
      }[];
    }[];
    readonly tool: {
      readonly backend: string;
      readonly versions: {
        readonly stanza: string;
      };
    };
  };
  readonly schemaVersion: string;
};

type RealStanzaBeneparRawDocument = {
  readonly raw: {
    readonly schemaVersion: string;
    readonly sentences: readonly {
      readonly constituency: {
        readonly parse: string;
      };
      readonly text: string;
      readonly tokens: readonly {
        readonly deprel: string;
        readonly lemma: string;
        readonly pos: string;
        readonly span: {
          readonly end: number;
          readonly start: number;
        };
        readonly text: string;
      }[];
    }[];
    readonly tool: {
      readonly backend: string;
      readonly versions: {
        readonly benepar: string;
        readonly stanza: string;
      };
    };
  };
};

function writable(): Pick<NodeJS.WriteStream, "write"> & { readonly value: () => string } {
  const chunks: string[] = [];

  return {
    value: () => chunks.join(""),
    write: (chunk: string | Uint8Array) => {
      chunks.push(String(chunk));

      return true;
    },
  };
}
