# prose-ast schema v1 — any English

> **Status (2026-07-02): stable parser surface.** The active parser emits the typed v1 `Document`
> tree from `packages/prose-ast/src/v1/` plus an optional normalized `AstStore` projection. Move 1
> shipped typed dependency edges and graded confidence. Moves 2-4 from the parser-architecture
> review were falsified/dropped; the leading-POS override remains a default-off flag.

This is the consumer-facing schema for the rich fusion `Document` output. For the normalized,
queryable store projection, see the
[store implementation](../../packages/prose-ast/src/v1/store.ts).

## Envelope

Every node carries:

`id?` · `kind` · `text` · `span` · `sourceRanges?` · `attrs` · `edges: { rel, node }[]` ·
`diagnostics: { severity, code, message, span? }[]` · `confidence` · `provenance`.

- `text` is rendered text.
- `span` is the source enclosure. `sourceRanges` is present when rendered text crosses Markdown
  syntax that needs per-character source mapping.
- `edges` now contains both structural tree edges and token dependency edges, so the rich `Document`
  is graph-shaped.
- `confidence` is in `[0, 1]`. Nodes with no diagnostics are `1`.
- `provenance` is one of `grammar`, `deep-grammar`, `lemmatizer`, `llm`.

## Node Kinds

The code emits typed linguistic kinds, not generic `Phrase`/`Token` wrappers.

Structural kinds:

- `Document`
- `Sentence`

Phrase/clause kinds:

- `Clause`
- `SubordinateClause`
- `Phrase`
- `NounPhrase`
- `NominalGroup`
- `VerbPhrase`
- `PrepositionalPhrase`
- `AdjectivePhrase`
- `AdverbPhrase`
- `QuantifierPhrase`
- `WhPhrase`

Token kinds:

- `Verb`
- `Noun`
- `ProperNoun`
- `Pronoun`
- `Article`
- `Adjective`
- `Adverb`
- `Auxiliary`
- `Preposition`
- `Particle`
- `Coordinator`
- `Subordinator`
- `Interjection`
- `Numeral`
- `Punctuation`
- `Symbol`
- `Other`

## Structural Edges

- `Document.edges`: `rel: "sentence"` to each `Sentence`.
- `Sentence` and phrase/clause nodes: `rel: "child"` for constituency nesting.
- Structural traversal should follow only `sentence`/`child`.

## Dependency Edges

Move 1 added typed token-to-token dependency edges alongside the existing attr pair. For every
non-root token with a head, fusion emits one edge from the token to its head token:

```json
{ "rel": "Subject", "node": { "id": "t2", "...": "..." } }
```

The edge `rel` is the closed role vocabulary derived from the UD `deprel`:

`Appositive` · `Auxiliary` · `Case` · `ClausalComplement` · `Conjunct` · `Coordinator` · `Copula` ·
`Dependent` · `Determiner` · `Expletive` · `IndirectObject` · `Marker` · `Modifier` · `Object` ·
`Oblique` · `Punctuation` · `Root` · `Subject` · `Vocative`.

The older attrs remain for compatibility:

- `attrs.deprel`: normalized UD relation, e.g. `nsubj`, `obj`, `obl:tmod`, `root`.
- `attrs.head`: head token id or `null`.
- `attrs.role`: the same role vocabulary used by typed dependency edges.

### Graph Semantics

The rich `Document` embeds head nodes by object reference in dependency edges. That is intentionally
a one-hop, embedded-bare-copy graph surface for consumers that want local navigation:

- follow `sentence`/`child` for the tree;
- inspect a token's non-structural edges for dependency heads;
- do not recursively treat dependency edges as structural children.

The normalized `AstStore` uses ids instead of embedded node objects for navigation and indexing.

## Token Attributes

Token attrs include:

- `pos`: UPOS from Stanza (`VERB`, `NOUN`, `PROPN`, ...).
- `tag`: PTB/XPOS tag (`VB`, `NN`, `NNP`, ...).
- `lemma`.
- `morph`: UD feature map.
- `deprel`, `head`, `role`.
- `ner` and `entity.type` when NER is present.
- Markdown inline attrs such as `code`, `emphasis`, `strong`, `linkReference`.

Punctuation is a first-class token (`Punctuation`, `pos: "PUNCT"`, `deprel: "punct"`), never
dropped.

## Phrase Attributes

Phrase/clause attrs include:

- `cat`: the original constituency category, including function tags when present (`NP`, `VP`,
  `NP-SBJ`, ...).
- `level`: `clause` or `phrase`.
- `func`: derived PTB-style function tag when dependency evidence supports it (`SBJ`, `TMP`, `LOC`,
  `DIR`, `PRP`, ...).
- `role`: dependency-role summary for the phrase head.

## Sentence Attributes

Sentence attrs include:

- `cat`: top constituency category.
- `headingPath`, `index`, `markdownKind`, and other Markdown structure metadata.
- `grammaticality` only when a deep-grammar result is projected onto the sentence.

## Provenance

Real producers today:

- `grammar`: the Stanza + benepar fusion output.
- `deep-grammar`: standalone grammaticality verdict artifacts.

Reserved future enum values:

- `lemmatizer`: reserved for a separate lemmatizer producer if one becomes distinct from Stanza.
- `llm`: reserved for constrained residual layers; the shipped normalizer is cache-and-freeze input
  rewriting, not an AST provenance producer.

Coreference currently lives on the `AstStore` projection as attrs (`refersTo`, `coref`). Its
provenance value is a free string supplied by the backend or defaults to `"coref"`; it is not the
tree-level `Node.provenance` enum.

## Confidence

Fusion confidence is diagnostics-graded:

- start at `1.0`;
- subtract `0.125` for each `info`;
- subtract `0.25` for each `warn`;
- subtract `0.5` for each `error`;
- floor at `0.125`.

There are deliberate scale divergences between producers:

- fusion `Document`: severity-weighted confidence as above;
- deep-grammar artifacts: still binary-ish (`1` or `0.5`) around verdict confidence;
- coreference store attrs: backend/default mention confidence, defaulting to `1` when absent.

Do not compare these values as calibrated probabilities across producers yet. Use them as
producer-local fail-loud signals.

## Document vs Store

There are two surfaces by design:

- **Fusion `Document`** is the rich parser output. It preserves typed nodes, constituency nesting,
  token attrs, typed dependency head edges, diagnostics, confidence, and provenance.
- **`AstStore`** is a navigation projection. It normalizes nodes into `{ root, nodes, indexes }` for
  traversal and lookup. Move-1 parity is deferred until the interpretation/query layer needs it.

Known divergences:

- tree token attrs use `pos`/`tag`/`morph`; store token attrs use `upos`/`xpos`/`feats`;
- tree token ids are per sentence (`t1`, `t2`, ...); store token ids are namespaced (`s1:t1`,
  `s1:t2`, ...);
- typed dependency edges exist on the fusion `Document`; store still exposes dependency through
  attrs and indexes.

No code unification is planned for this cleanup slice.

## Tooling

The stable default parser is **Stanza combined + benepar**:

- Stanza provides UD-native POS, lemma, morphology, dependency heads, and NER.
- benepar provides constituency nesting on the shared tokenization.
- The spec-register normalizer is shipped as a cache-and-freeze front end for terse UI/spec
  imperatives; it never runs in the deterministic gate.
- The leading-POS override is retained only as a default-off diagnostic/experiment flag.
