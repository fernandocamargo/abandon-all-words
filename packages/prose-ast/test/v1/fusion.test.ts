import assert from "node:assert/strict";
import test from "node:test";

import { v1 } from "@aaw/prose-ast";
import type { Node } from "@aaw/prose-ast/v1/index";

void test("fuses PTB constituency and UD token attributes into prose-ast/v1", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      parse: "(S (NP (JJ Aesthetic) (NN Appreciation) (CC and) (NNP Spanish) (NNP Art)) (: :))",
      text: "Aesthetic Appreciation and Spanish Art:",
      tokens: [
        token({
          deprel: "amod",
          head: 1,
          lemma: "aesthetic",
          pos: "ADJ",
          span: { start: 0, end: 9 },
          tag: "JJ",
          text: "Aesthetic",
        }),
        token({
          deprel: "root",
          head: null,
          index: 1,
          lemma: "Appreciation",
          pos: "NOUN",
          span: { start: 10, end: 22 },
          tag: "NN",
          text: "Appreciation",
        }),
        token({
          deprel: "cc",
          head: 4,
          index: 2,
          lemma: "and",
          pos: "CCONJ",
          span: { start: 23, end: 26 },
          tag: "CC",
          text: "and",
        }),
        token({
          deprel: "compound",
          head: 4,
          index: 3,
          lemma: "Spanish",
          pos: "PROPN",
          span: { start: 27, end: 34 },
          tag: "NNP",
          text: "Spanish",
        }),
        token({
          deprel: "conj",
          head: 1,
          index: 4,
          lemma: "Art",
          pos: "PROPN",
          span: { start: 35, end: 38 },
          tag: "NNP",
          text: "Art",
        }),
        token({
          deprel: "punct",
          head: 1,
          index: 5,
          lemma: ":",
          pos: "PUNCT",
          span: { start: 38, end: 39 },
          tag: ":",
          text: ":",
        }),
      ],
    }),
  });
  const sentence = firstSentence(document.root);
  const phrases = nodesAtAnyLevel(sentence, ["clause", "phrase"]);
  const tokens = nodesAtLevel(sentence, "token");

  assert.deepEqual(
    phrases.map((node) => node.attrs["cat"]),
    ["S", "NP"],
  );
  assert.deepEqual(
    phrases.map((node) => node.kind),
    ["Clause", "NounPhrase"],
  );
  assert.deepEqual(
    tokens.map((node) => node.text),
    ["Aesthetic", "Appreciation", "and", "Spanish", "Art", ":"],
  );
  assert.deepEqual(
    tokens.map((node) => node.kind),
    ["Adjective", "Noun", "Coordinator", "ProperNoun", "ProperNoun", "Punctuation"],
  );
  assert.deepEqual(tokens[0]?.attrs, {
    deprel: "amod",
    head: "t2",
    lemma: "aesthetic",
    level: "token",
    morph: {},
    pos: "ADJ",
    role: "Modifier",
    tag: "JJ",
  });
  assert.equal(v1.edgeRels.includes("Subject"), true);
  assert.equal(v1.edgeRels.includes("Modifier"), true);
  assert.deepEqual(edgeSummary(tokens[0]), [["Modifier", "t2", "Appreciation"]]);
  assert.deepEqual(edgeSummary(tokens[1]), []);
  assert.deepEqual(edgeSummary(tokens[2]), [["Coordinator", "t5", "Art"]]);
  assert.equal(sentence.confidence, 1);
  assert.equal(
    tokens.every((node) => node.confidence === 1),
    true,
  );
});

void test("does not inspect gold when fusing raw linguistic output", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      parse: "(NP (NNP Open) (NNPS Reports) (. .))",
      text: "Open Reports.",
      tokens: [
        token({
          deprel: "compound",
          head: 1,
          lemma: "Open",
          pos: "PROPN",
          span: { start: 0, end: 4 },
          tag: "NNP",
          text: "Open",
        }),
        token({
          deprel: "root",
          head: null,
          index: 1,
          lemma: "Reports",
          pos: "PROPN",
          span: { start: 5, end: 12 },
          tag: "NNPS",
          text: "Reports",
        }),
        token({
          deprel: "punct",
          head: 1,
          index: 2,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 12, end: 13 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const sentence = firstSentence(document.root);
  const [open] = nodesAtLevel(sentence, "token");
  const [phrase] = nodesAtLevel(sentence, "phrase");

  assert.equal(open?.kind, "ProperNoun");
  assert.equal(open?.confidence, 1);
  assert.deepEqual(open?.diagnostics, []);
  assert.equal(phrase?.kind, "NounPhrase");
  assert.equal(phrase?.confidence, 1);
  assert.deepEqual(phrase?.diagnostics, []);
});

void test("lowers confidence when a promoted imperative still projects as a full noun phrase", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      diagnostics: [
        {
          code: "linguistics.leading_pos_override.promoted",
          message: "Leading token was promoted by the default-off override.",
          severity: "info",
        },
      ],
      parse: "(NP (VB Open) (NNP Components) (. .))",
      text: "Open Components.",
      tokens: [
        token({
          deprel: "root",
          head: null,
          lemma: "open",
          morph: {
            Mood: "Imp",
            Person: "2",
            VerbForm: "Fin",
          },
          pos: "VERB",
          span: { start: 0, end: 4 },
          tag: "VB",
          text: "Open",
        }),
        token({
          deprel: "obj",
          head: 0,
          index: 1,
          lemma: "Components",
          pos: "PROPN",
          span: { start: 5, end: 15 },
          tag: "NNP",
          text: "Components",
        }),
        token({
          deprel: "punct",
          head: 0,
          index: 2,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 15, end: 16 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const sentence = firstSentence(document.root);
  const [phrase] = nodesAtLevel(sentence, "phrase");
  const [open, components] = nodesAtLevel(sentence, "token");

  assert.equal(sentence.confidence, 0.875);
  assert.equal(phrase?.kind, "NounPhrase");
  assert.equal(phrase?.confidence, 0.75);
  assert.deepEqual(
    phrase?.diagnostics.map((item) => item.code),
    ["constituency-promoted-imperative-np"],
  );
  assert.deepEqual(edgeSummary(components), [["Object", "t1", "Open"]]);
  assert.deepEqual(edgeSummary(open), []);
});

void test("flags cross-layer PTB preterminal and token tag disagreement", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      parse: "(S (VB Open) (. .))",
      text: "Open.",
      tokens: [
        token({
          deprel: "root",
          head: null,
          lemma: "Open",
          pos: "PROPN",
          span: { start: 0, end: 4 },
          tag: "NNP",
          text: "Open",
        }),
        token({
          deprel: "punct",
          head: 0,
          index: 1,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 4, end: 5 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const [open, period] = nodesAtLevel(firstSentence(document.root), "token");

  assert.equal(open?.kind, "ProperNoun");
  assert.equal(open?.confidence, 0.75);
  assert.deepEqual(
    open?.diagnostics.map((item) => item.code),
    ["cross-layer.tag-disagreement"],
  );
  assert.equal(period?.confidence, 1);
  assert.deepEqual(period?.diagnostics, []);
});

void test("grades confidence by diagnostic severity", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      diagnostics: [
        {
          code: "source-note",
          message: "Low-impact source note.",
          severity: "info",
        },
        {
          code: "source-error",
          message: "High-impact source error.",
          severity: "error",
        },
      ],
      parse: "(S (VB Open) (. .))",
      text: "Open.",
      tokens: [
        token({
          deprel: "root",
          head: null,
          lemma: "open",
          pos: "VERB",
          span: { start: 0, end: 4 },
          tag: "VB",
          text: "Open",
        }),
        token({
          deprel: "punct",
          head: 0,
          index: 1,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 4, end: 5 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const sentence = firstSentence(document.root);

  assert.equal(sentence.confidence, 0.375);
});

void test("derives constituency function tags from dependency attachments", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      parse: "(S (NP (NNS Cats)) (VP (VBP sleep) (PP (IN in) (NNP Berlin))) (. .))",
      text: "Cats sleep in Berlin.",
      tokens: [
        token({
          deprel: "nsubj",
          head: 1,
          lemma: "cat",
          pos: "NOUN",
          span: { start: 0, end: 4 },
          tag: "NNS",
          text: "Cats",
        }),
        token({
          deprel: "root",
          head: null,
          index: 1,
          lemma: "sleep",
          pos: "VERB",
          span: { start: 5, end: 10 },
          tag: "VBP",
          text: "sleep",
        }),
        token({
          deprel: "case",
          head: 3,
          index: 2,
          lemma: "in",
          pos: "ADP",
          span: { start: 11, end: 13 },
          tag: "IN",
          text: "in",
        }),
        token({
          deprel: "obl",
          head: 1,
          index: 3,
          lemma: "Berlin",
          ner: "GPE",
          pos: "PROPN",
          span: { start: 14, end: 20 },
          tag: "NNP",
          text: "Berlin",
        }),
        token({
          deprel: "punct",
          head: 1,
          index: 4,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 20, end: 21 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const sentence = firstSentence(document.root);
  const phrases = nodesAtAnyLevel(sentence, ["clause", "phrase"]);
  const subject = phrases.find((phrase) => phrase.text === "Cats");
  const locative = phrases.find((phrase) => phrase.text === "in Berlin");

  assert.equal(subject?.kind, "NounPhrase");
  assert.equal(subject?.attrs["cat"], "NP");
  assert.equal(subject?.attrs["func"], "SBJ");
  assert.equal(subject?.attrs["role"], "Subject");
  assert.equal(locative?.kind, "PrepositionalPhrase");
  assert.equal(locative?.attrs["cat"], "PP");
  assert.equal(locative?.attrs["func"], "LOC");
  assert.equal(locative?.attrs["role"], "Oblique");
});

void test("derives residual constituency function tags from dependency evidence", () => {
  const document = v1.fromRawLinguisticsDocument({
    document: rawDocument({
      parse:
        "(S (NP (NNS Cats)) (VP (VBP sleep) (ADVP (RB quickly)) (PP (IN to) (NNP Paris)) (S (TO to) (VP (VB rest)))) (. .))",
      text: "Cats sleep quickly to Paris to rest.",
      tokens: [
        token({
          deprel: "nsubj",
          head: 1,
          lemma: "cat",
          pos: "NOUN",
          span: { start: 0, end: 4 },
          tag: "NNS",
          text: "Cats",
        }),
        token({
          deprel: "root",
          head: null,
          index: 1,
          lemma: "sleep",
          pos: "VERB",
          span: { start: 5, end: 10 },
          tag: "VBP",
          text: "sleep",
        }),
        token({
          deprel: "advmod",
          head: 1,
          index: 2,
          lemma: "quickly",
          pos: "ADV",
          span: { start: 11, end: 18 },
          tag: "RB",
          text: "quickly",
        }),
        token({
          deprel: "case",
          head: 4,
          index: 3,
          lemma: "to",
          pos: "ADP",
          span: { start: 19, end: 21 },
          tag: "IN",
          text: "to",
        }),
        token({
          deprel: "obl:dir",
          head: 1,
          index: 4,
          lemma: "Paris",
          ner: "GPE",
          pos: "PROPN",
          span: { start: 22, end: 27 },
          tag: "NNP",
          text: "Paris",
        }),
        token({
          deprel: "mark",
          head: 6,
          index: 5,
          lemma: "to",
          pos: "PART",
          span: { start: 28, end: 30 },
          tag: "TO",
          text: "to",
        }),
        token({
          deprel: "advcl",
          head: 1,
          index: 6,
          lemma: "rest",
          pos: "VERB",
          span: { start: 31, end: 35 },
          tag: "VB",
          text: "rest",
        }),
        token({
          deprel: "punct",
          head: 1,
          index: 7,
          lemma: ".",
          pos: "PUNCT",
          span: { start: 35, end: 36 },
          tag: ".",
          text: ".",
        }),
      ],
    }),
  });
  const phrases = nodesAtAnyLevel(firstSentence(document.root), ["clause", "phrase"]);
  const manner = phrases.find((phrase) => phrase.text === "quickly");
  const directional = phrases.find((phrase) => phrase.text === "to Paris");
  const purpose = phrases.find((phrase) => phrase.text === "to rest");

  assert.equal(manner?.attrs["cat"], "ADVP");
  assert.equal(manner?.attrs["func"], undefined);
  assert.equal(directional?.attrs["cat"], "PP");
  assert.equal(directional?.attrs["func"], "DIR");
  assert.equal(purpose?.attrs["cat"], "S");
  assert.equal(purpose?.attrs["func"], "PRP");
});

function rawDocument(input: {
  readonly diagnostics?: readonly RawDiagnosticFixture[];
  readonly parse: string;
  readonly text: string;
  readonly tokens: readonly RawTokenFixture[];
}): Parameters<typeof v1.fromRawLinguisticsDocument>[0]["document"] {
  return {
    raw: {
      sentences: [
        {
          constituency: {
            format: "ptb",
            parse: input.parse,
          },
          diagnostics: input.diagnostics ?? [],
          id: "fixture#sentence-1",
          text: input.text,
          tokens: input.tokens,
        },
      ],
    },
    sentenceSourceMap: [
      {
        headingPath: [],
        id: "fixture#sentence-1",
        index: 0,
        markdownKind: "statement",
        span: {
          start: 0,
          end: input.text.length,
        },
        text: input.text,
      },
    ],
    source: {
      lineCount: 1,
      path: "fixture.txt",
    },
  };
}

function token(
  input: Partial<RawTokenFixture> & Pick<RawTokenFixture, "span" | "text">,
): RawTokenFixture {
  return {
    deprel: input.deprel ?? "dep",
    head: "head" in input ? (input.head ?? null) : 0,
    index: input.index ?? 0,
    lemma: input.lemma ?? input.text.toLowerCase(),
    morph: input.morph ?? {},
    ...(input.ner === undefined ? {} : { ner: input.ner }),
    pos: input.pos ?? "X",
    span: input.span,
    tag: input.tag ?? "XX",
    text: input.text,
  };
}

function firstSentence(root: Node): Node {
  const sentence = root.edges[0]?.node;

  if (sentence === undefined) {
    assert.fail("Expected a sentence.");
  }

  return sentence;
}

function nodesAtLevel(root: Node, level: string): readonly Node[] {
  return [
    ...(root.attrs["level"] === level ? [root] : []),
    ...root.edges.flatMap((edge) =>
      structuralEdge(edge.rel) ? nodesAtLevel(edge.node, level) : [],
    ),
  ];
}

function nodesAtAnyLevel(root: Node, levels: readonly string[]): readonly Node[] {
  return [
    ...(typeof root.attrs["level"] === "string" && levels.includes(root.attrs["level"])
      ? [root]
      : []),
    ...root.edges.flatMap((edge) =>
      structuralEdge(edge.rel) ? nodesAtAnyLevel(edge.node, levels) : [],
    ),
  ];
}

function structuralEdge(rel: string): boolean {
  return rel === "child" || rel === "sentence";
}

function edgeSummary(
  node: Node | undefined,
): readonly (readonly [string, string | undefined, string])[] {
  return node?.edges.map((item) => [item.rel, item.node.id, item.node.text] as const) ?? [];
}

type RawTokenFixture = {
  readonly deprel: string;
  readonly head: number | null;
  readonly index: number;
  readonly lemma: string;
  readonly morph: Record<string, string>;
  readonly ner?: string | undefined;
  readonly pos: string;
  readonly span: { readonly end: number; readonly start: number };
  readonly tag: string;
  readonly text: string;
};

type RawDiagnosticFixture = {
  readonly code: string;
  readonly message: string;
  readonly severity: "error" | "info" | "warn";
};
