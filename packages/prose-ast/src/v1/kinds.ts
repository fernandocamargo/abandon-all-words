export const tokenNodeKinds = [
  "Adjective",
  "Adverb",
  "Article",
  "Auxiliary",
  "Coordinator",
  "Interjection",
  "Noun",
  "Numeral",
  "Other",
  "Particle",
  "Preposition",
  "Pronoun",
  "ProperNoun",
  "Punctuation",
  "Subordinator",
  "Symbol",
  "Verb",
] as const;

export const phraseNodeKinds = [
  "AdjectivePhrase",
  "AdverbPhrase",
  "Clause",
  "NominalGroup",
  "NounPhrase",
  "Phrase",
  "PrepositionalPhrase",
  "QuantifierPhrase",
  "SubordinateClause",
  "VerbPhrase",
  "WhPhrase",
] as const;

export const linguisticNodeKinds = [...phraseNodeKinds, ...tokenNodeKinds] as const;
export const dependencyEdgeRels = [
  "Appositive",
  "Auxiliary",
  "Case",
  "ClausalComplement",
  "Conjunct",
  "Coordinator",
  "Copula",
  "Dependent",
  "Determiner",
  "Expletive",
  "IndirectObject",
  "Marker",
  "Modifier",
  "Object",
  "Oblique",
  "Punctuation",
  "Root",
  "Subject",
  "Vocative",
] as const;

export type TokenNodeKind = (typeof tokenNodeKinds)[number];
export type PhraseNodeKind = (typeof phraseNodeKinds)[number];
export type LinguisticNodeKind = (typeof linguisticNodeKinds)[number];
export type LinguisticNodeLevel = "clause" | "phrase" | "token";
export type DependencyEdgeRel = (typeof dependencyEdgeRels)[number];

const tokenKindByUpObject = {
  ADJ: "Adjective",
  ADP: "Preposition",
  ADV: "Adverb",
  AUX: "Auxiliary",
  CCONJ: "Coordinator",
  DET: "Article",
  INTJ: "Interjection",
  NOUN: "Noun",
  NUM: "Numeral",
  PART: "Particle",
  PRON: "Pronoun",
  PROPN: "ProperNoun",
  PUNCT: "Punctuation",
  SCONJ: "Subordinator",
  SYM: "Symbol",
  VERB: "Verb",
  X: "Other",
} as const satisfies Readonly<Record<string, TokenNodeKind>>;

const phraseKindByCatObject = {
  ADJP: "AdjectivePhrase",
  ADVP: "AdverbPhrase",
  NP: "NounPhrase",
  NML: "NominalGroup",
  PP: "PrepositionalPhrase",
  QP: "QuantifierPhrase",
  S: "Clause",
  SBAR: "SubordinateClause",
  VP: "VerbPhrase",
} as const satisfies Readonly<Record<string, PhraseNodeKind>>;

const roleByDeprelObject = {
  acl: "Modifier",
  advcl: "Modifier",
  advmod: "Modifier",
  amod: "Modifier",
  appos: "Appositive",
  aux: "Auxiliary",
  case: "Case",
  cc: "Coordinator",
  ccomp: "ClausalComplement",
  compound: "Modifier",
  conj: "Conjunct",
  cop: "Copula",
  csubj: "Subject",
  dep: "Dependent",
  det: "Determiner",
  discourse: "Modifier",
  dislocated: "Dependent",
  dobj: "Object",
  expl: "Expletive",
  fixed: "Modifier",
  flat: "Modifier",
  goeswith: "Modifier",
  iobj: "IndirectObject",
  list: "Dependent",
  mark: "Marker",
  nmod: "Modifier",
  nsubj: "Subject",
  nummod: "Modifier",
  obj: "Object",
  obl: "Oblique",
  orphan: "Dependent",
  parataxis: "Dependent",
  punct: "Punctuation",
  reparandum: "Modifier",
  root: "Root",
  vocative: "Vocative",
  xcomp: "ClausalComplement",
} as const satisfies Readonly<Record<string, DependencyEdgeRel>>;

const tokenKindByUp: Readonly<Record<string, TokenNodeKind>> = tokenKindByUpObject;
const phraseKindByCat: Readonly<Record<string, PhraseNodeKind>> = phraseKindByCatObject;
const roleByDeprel: Readonly<Record<string, DependencyEdgeRel>> = roleByDeprelObject;

export function tokenKind(upos: string): TokenNodeKind {
  return tokenKindByUp[upos.toUpperCase()] ?? "Other";
}

export function phraseKind(cat: string): PhraseNodeKind {
  const base = baseCategory(cat);

  return base.startsWith("WH") ? "WhPhrase" : (phraseKindByCat[base] ?? "Phrase");
}

export function phraseLevel(kind: PhraseNodeKind): LinguisticNodeLevel {
  return kind === "Clause" || kind === "SubordinateClause" ? "clause" : "phrase";
}

export function roleFromDeprel(deprel: string): DependencyEdgeRel {
  const normalized = normalizeDeprel(deprel);

  return roleByDeprel[normalized] ?? roleByDeprel[baseDeprel(normalized)] ?? "Dependent";
}

function normalizeDeprel(value: string): string {
  return value === "ROOT" ? "root" : value.toLowerCase();
}

function baseCategory(value: string): string {
  return value.split("-")[0]?.toUpperCase() ?? value.toUpperCase();
}

function baseDeprel(value: string): string {
  return value.split(":")[0] ?? value;
}
