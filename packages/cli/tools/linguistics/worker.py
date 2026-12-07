from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from importlib import metadata
from typing import Any, Optional, Protocol, TextIO

JsonObject = dict[str, object]


@dataclass(frozen=True)
class SentenceInput:
    id: str
    text: str


@dataclass(frozen=True)
class Request:
    request_id: str
    sentences: Sequence[SentenceInput]


@dataclass(frozen=True)
class ToolConfig:
    backend: str
    benepar_model: str
    leading_pos_override: str
    spacy_model: str
    stanza_model_dir: str
    stanza_ner_package: str
    stanza_package: str
    stanza_processors: str


class Backend(Protocol):
    def analyze(self, sentences: Sequence[SentenceInput]) -> JsonObject: ...


def main(argv: Optional[Sequence[str]] = None) -> int:
    options = parse_args(argv)
    backend = backend_for(
        ToolConfig(
            backend=options.backend,
            benepar_model=options.benepar_model,
            leading_pos_override=options.leading_pos_override,
            spacy_model=options.spacy_model,
            stanza_model_dir=options.stanza_model_dir,
            stanza_ner_package=options.stanza_ner_package,
            stanza_package=options.stanza_package,
            stanza_processors=options.stanza_processors,
        )
    )
    stream_requests(StreamInput(stdin=sys.stdin, stdout=sys.stdout, backend=backend))

    return 0


def parse_args(argv: Optional[Sequence[str]]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="AAW raw linguistics JSON-lines worker")
    parser.add_argument(
        "--backend",
        choices=["stanza-benepar", "spacy-benepar", "stanza", "fixture"],
        default="stanza-benepar",
    )
    parser.add_argument("--spacy-model", default="en_core_web_sm")
    parser.add_argument("--benepar-model", default="benepar_en3")
    parser.add_argument(
        "--leading-pos-override",
        choices=["off", "spacy-variant-b", "benepar-preterminal"],
        default="off",
    )
    parser.add_argument(
        "--stanza-model-dir",
        default=os.environ.get("AAW_STANZA_MODEL_DIR", "/tmp/aaw-stanza-resources"),
    )
    parser.add_argument("--stanza-package", default="combined")
    parser.add_argument("--stanza-ner-package", default="ontonotes-ww-multi_nocharlm")
    parser.add_argument("--stanza-processors", default="tokenize,mwt,pos,lemma,depparse,ner")

    return parser.parse_args(argv)


def backend_for(config: ToolConfig) -> Backend:
    if config.backend == "fixture":
        return FixtureBackend()
    if config.backend == "stanza-benepar":
        return StanzaBeneparBackend(config)
    if config.backend == "stanza":
        return StanzaBackend(config)

    return SpacyBeneparBackend(config)


def stream_requests(input: StreamInput) -> None:
    rows = (
        handle_request(line=line, backend=input.backend) for line in input.stdin if line.strip()
    )
    for row in rows:
        input.stdout.write(f"{json.dumps(row, ensure_ascii=False, sort_keys=True)}\n")
        input.stdout.flush()


@dataclass(frozen=True)
class StreamInput:
    stdin: TextIO
    stdout: TextIO
    backend: Backend


def handle_request(line: str, backend: Backend) -> JsonObject:
    try:
        payload = parse_payload(line)
        return {
            **backend.analyze(payload.sentences),
            "requestId": payload.request_id,
        }
    except Exception as error:
        return {
            "diagnostics": [
                {
                    "code": "linguistics.worker.error",
                    "message": str(error),
                    "severity": "error",
                }
            ],
            "requestId": "unknown",
            "schemaVersion": "linguistics/raw/v0",
            "sentences": [],
            "tool": {
                "backend": "error",
            },
        }


def parse_payload(line: str) -> Request:
    payload = json.loads(line)

    if not isinstance(payload, dict):
        raise ValueError("Request must be a JSON object.")

    request_id = payload.get("requestId")
    sentences = payload.get("sentences")

    if not isinstance(request_id, str) or not isinstance(sentences, list):
        raise ValueError("Request must include requestId and sentences.")

    return Request(
        request_id=request_id,
        sentences=[sentence_input(value) for value in sentences],
    )


def sentence_input(value: object) -> SentenceInput:
    if not isinstance(value, dict):
        raise ValueError("Sentence entries must be JSON objects.")

    sentence_id = value.get("id")
    text = value.get("text")

    if not isinstance(sentence_id, str) or not isinstance(text, str):
        raise ValueError("Sentence entries must include string id and text.")

    return SentenceInput(id=sentence_id, text=text)


class FixtureBackend:
    def analyze(self, sentences: Sequence[SentenceInput]) -> JsonObject:
        return {
            "diagnostics": [],
            "schemaVersion": "linguistics/raw/v0",
            "sentences": [fixture_sentence(sentence) for sentence in sentences],
            "tool": {
                "backend": "fixture",
                "beneparModel": "fixture",
                "spacyModel": "fixture",
                "versions": {},
            },
        }


class SpacyBeneparBackend:
    _nlp: Any
    _tool: JsonObject

    def __init__(self, config: ToolConfig) -> None:
        self._nlp = load_spacy_benepar(config)
        self._tool = {
            "backend": "spacy-benepar",
            "beneparModel": config.benepar_model,
            "spacyModel": config.spacy_model,
            "versions": {
                "benepar": version_for("benepar"),
                "spacy": version_for("spacy"),
            },
        }

    def analyze(self, sentences: Sequence[SentenceInput]) -> JsonObject:
        return {
            "diagnostics": [],
            "schemaVersion": "linguistics/raw/v0",
            "sentences": [
                spacy_sentence(sentence=sentence, doc=doc)
                for sentence, doc in zip(
                    sentences, self._nlp.pipe([item.text for item in sentences])
                )
            ],
            "tool": self._tool,
        }


class StanzaBackend:
    _nlp: Any
    _tool: JsonObject

    def __init__(self, config: ToolConfig) -> None:
        self._nlp = load_stanza(config)
        self._tool = {
            "backend": "stanza",
            "stanzaModelDir": config.stanza_model_dir,
            "stanzaNerPackage": config.stanza_ner_package,
            "stanzaPackage": config.stanza_package,
            "stanzaProcessors": config.stanza_processors,
            "versions": {
                "stanza": version_for("stanza"),
            },
        }

    def analyze(self, sentences: Sequence[SentenceInput]) -> JsonObject:
        analyses = stanza_analyses(sentences=sentences, nlp=self._nlp)

        return {
            "diagnostics": [],
            "schemaVersion": "linguistics/raw/v0",
            "sentences": [
                stanza_sentence(sentence=sentence, analysis=analysis, constituency=None)
                for sentence, analysis in zip(sentences, analyses)
            ],
            "tool": self._tool,
        }


class StanzaBeneparBackend:
    _benepar_nlp: Any
    _leading_pos_override: Optional["LeadingPosOverride"]
    _stanza_nlp: Any
    _tool: JsonObject

    def __init__(self, config: ToolConfig) -> None:
        self._stanza_nlp = load_stanza(config)
        self._benepar_nlp = load_benepar_host(config)
        self._leading_pos_override = leading_pos_override_for(config)
        self._tool = {
            "backend": "stanza-benepar",
            "beneparModel": config.benepar_model,
            **(
                {"leadingPosOverride": leading_pos_override_tool(config)}
                if config.leading_pos_override != "off"
                else {}
            ),
            "stanzaModelDir": config.stanza_model_dir,
            "stanzaNerPackage": config.stanza_ner_package,
            "stanzaPackage": config.stanza_package,
            "stanzaProcessors": config.stanza_processors,
            "versions": {
                "benepar": version_for("benepar"),
                "spacy": version_for("spacy"),
                "stanza": version_for("stanza"),
            },
        }

    def analyze(self, sentences: Sequence[SentenceInput]) -> JsonObject:
        analyses = stanza_analyses(sentences=sentences, nlp=self._stanza_nlp)
        analyses = apply_leading_pos_override(
            analyses=analyses,
            benepar_nlp=self._benepar_nlp,
            override=self._leading_pos_override,
            sentences=sentences,
            stanza_nlp=self._stanza_nlp,
        )
        docs = [
            benepar_doc_from_stanza(
                analysis=analysis,
                vocab=self._benepar_nlp.vocab,
            )
            for analysis in analyses
        ]
        parsed_docs = list(self._benepar_nlp.pipe(docs))

        return {
            "diagnostics": [],
            "schemaVersion": "linguistics/raw/v0",
            "sentences": [
                stanza_benepar_sentence(sentence=sentence, analysis=analysis, doc=doc)
                for sentence, analysis, doc in zip(sentences, analyses, parsed_docs)
            ],
            "tool": self._tool,
        }


def load_spacy_benepar(config: ToolConfig) -> Any:
    import spacy

    __import__("benepar")
    nlp = spacy.load(config.spacy_model, disable=["ner"])

    if "benepar" not in nlp.pipe_names:
        nlp.add_pipe("benepar", config={"model": config.benepar_model})

    return nlp


def load_spacy_pos(config: ToolConfig) -> Any:
    import spacy

    return spacy.load(config.spacy_model, disable=["parser", "ner"])


def load_stanza(config: ToolConfig) -> Any:
    import stanza  # type: ignore[import-untyped]
    from stanza.pipeline.core import DownloadMethod  # type: ignore[import-untyped]

    return stanza.Pipeline(
        dir=config.stanza_model_dir,
        download_method=DownloadMethod.NONE,
        lang="en",
        package=stanza_packages(config),
        processors=config.stanza_processors,
        tokenize_no_ssplit=True,
        use_gpu=False,
        verbose=False,
    )


def stanza_packages(config: ToolConfig) -> object:
    processors = [processor.strip() for processor in config.stanza_processors.split(",")]

    if "ner" not in processors:
        return config.stanza_package

    return {
        processor: config.stanza_ner_package if processor == "ner" else config.stanza_package
        for processor in processors
        if processor
    }


def load_benepar_host(config: ToolConfig) -> Any:
    import spacy

    __import__("benepar")
    nlp = spacy.blank("en")
    nlp.add_pipe("benepar", config={"model": config.benepar_model})

    return nlp


def spacy_sentence(sentence: SentenceInput, doc: Any) -> JsonObject:
    spans = list(doc.sents)
    span = spans[0] if spans else doc[:]
    tokens = list(span)
    token_ids = {int(token.i): index for index, token in enumerate(tokens)}

    return {
        "constituency": constituency_for(span),
        "diagnostics": multiple_sentence_diagnostics(sentence=sentence, spans=spans),
        "id": sentence.id,
        "text": sentence.text,
        "tokens": [
            spacy_token(SpacyTokenInput(token=token, token_ids=token_ids)) for token in tokens
        ],
    }


def stanza_analyses(sentences: Sequence[SentenceInput], nlp: Any) -> list[StanzaAnalysis]:
    docs = nlp.bulk_process([sentence.text for sentence in sentences])

    return [stanza_analysis(sentence=sentence, doc=doc) for sentence, doc in zip(sentences, docs)]


def stanza_analysis(sentence: SentenceInput, doc: Any) -> StanzaAnalysis:
    spans = list(doc.sentences)
    stanza_span = spans[0] if spans else None
    words = [] if stanza_span is None else list(stanza_span.words)
    word_spans = [] if stanza_span is None else stanza_word_spans(sentence.text, stanza_span)
    entities = stanza_entities(doc)

    return StanzaAnalysis(
        diagnostics=[],
        doc=doc,
        entities=entities,
        override_events=[],
        spans=spans,
        token_diagnostics={},
        word_spans=word_spans,
        words=words,
    )


@dataclass(frozen=True)
class StanzaAnalysis:
    diagnostics: Sequence[JsonObject]
    doc: Any
    entities: Sequence["StanzaEntity"]
    override_events: Sequence[JsonObject]
    spans: Sequence[object]
    token_diagnostics: Mapping[int, Sequence[JsonObject]]
    word_spans: Sequence[FixturePart]
    words: Sequence[Any]


class LeadingPosOverride(Protocol):
    def apply(
        self,
        benepar_nlp: Any,
        sentences: Sequence[SentenceInput],
        analyses: Sequence[StanzaAnalysis],
        stanza_nlp: Any,
    ) -> Sequence[StanzaAnalysis]: ...


class SpacyVariantBLeadingPosOverride:
    _nlp: Any

    def __init__(self, config: ToolConfig) -> None:
        self._nlp = load_spacy_pos(config)

    def apply(
        self,
        benepar_nlp: Any,
        sentences: Sequence[SentenceInput],
        analyses: Sequence[StanzaAnalysis],
        stanza_nlp: Any,
    ) -> Sequence[StanzaAnalysis]:
        docs = list(self._nlp.pipe([sentence.text for sentence in sentences]))

        return [
            apply_spacy_variant_b_decision(
                analysis=analysis,
                doc=doc,
                sentence=sentence,
                stanza_nlp=stanza_nlp,
            )
            for sentence, analysis, doc in zip(sentences, analyses, docs)
        ]


class BeneparPreterminalLeadingPosOverride:
    def apply(
        self,
        benepar_nlp: Any,
        sentences: Sequence[SentenceInput],
        analyses: Sequence[StanzaAnalysis],
        stanza_nlp: Any,
    ) -> Sequence[StanzaAnalysis]:
        docs = [
            benepar_doc_from_stanza(
                analysis=analysis,
                vocab=benepar_nlp.vocab,
            )
            for analysis in analyses
        ]
        parsed_docs = list(benepar_nlp.pipe(docs))

        return [
            apply_benepar_preterminal_decision(
                analysis=analysis,
                benepar_preterminal=first_preterminal_for_benepar_doc(doc),
                sentence=sentence,
                stanza_nlp=stanza_nlp,
            )
            for sentence, analysis, doc in zip(sentences, analyses, parsed_docs)
        ]


@dataclass(frozen=True)
class LeadingPosOverrideDecision:
    benepar_preterminal: str
    code: str
    competing_finite_root: bool
    imperative_gate_rejects: Sequence[str]
    lemma: str
    mode: str
    promoted: bool
    reason: str
    span: Optional["FixturePart"]
    spacy_tag: str
    spacy_verb_form: Sequence[str]
    spacy_pos: str
    spacy_text: str
    stanza_pos: str
    stanza_text: str

    def diagnostic(self, sentence: SentenceInput) -> JsonObject:
        return {
            "code": f"linguistics.leading_pos_override.{self.code}",
            "message": f"Leading POS override {self.reason} for {sentence.id}.",
            "severity": "info",
            **(
                {}
                if self.span is None
                else {"span": {"end": self.span.end, "start": self.span.start}}
            ),
        }

    def event(self, sentence: SentenceInput) -> JsonObject:
        return {
            "beneparPreterminal": self.benepar_preterminal,
            "competingFiniteRoot": self.competing_finite_root,
            "id": sentence.id,
            "imperativeGateRejects": list(self.imperative_gate_rejects),
            "lemma": self.lemma,
            "mode": self.mode,
            "promoted": self.promoted,
            "reason": self.reason,
            "spacyPos": self.spacy_pos,
            "spacyTag": self.spacy_tag,
            "spacyText": self.spacy_text,
            "spacyVerbForm": list(self.spacy_verb_form),
            "stanzaPos": self.stanza_pos,
            "stanzaText": self.stanza_text,
        }


def leading_pos_override_for(config: ToolConfig) -> Optional[LeadingPosOverride]:
    if config.leading_pos_override == "spacy-variant-b":
        return SpacyVariantBLeadingPosOverride(config)
    if config.leading_pos_override == "benepar-preterminal":
        return BeneparPreterminalLeadingPosOverride()

    return None


def leading_pos_override_tool(config: ToolConfig) -> JsonObject:
    return (
        {
            "enabled": True,
            "mode": config.leading_pos_override,
            "spacyModel": config.spacy_model,
        }
        if config.leading_pos_override != "off"
        else {"enabled": False, "mode": "off"}
    )


def apply_leading_pos_override(
    analyses: Sequence[StanzaAnalysis],
    benepar_nlp: Any,
    override: Optional[LeadingPosOverride],
    sentences: Sequence[SentenceInput],
    stanza_nlp: Any,
) -> Sequence[StanzaAnalysis]:
    return (
        analyses
        if override is None
        else override.apply(
            benepar_nlp=benepar_nlp,
            sentences=sentences,
            analyses=analyses,
            stanza_nlp=stanza_nlp,
        )
    )


def apply_spacy_variant_b_decision(
    analysis: StanzaAnalysis,
    doc: Any,
    sentence: SentenceInput,
    stanza_nlp: Any,
) -> StanzaAnalysis:
    leading_word = analysis.words[0] if analysis.words else None
    leading_span = analysis.word_spans[0] if analysis.word_spans else None
    spacy_token = first_exact_spacy_token(doc=doc, span=leading_span)
    decision = spacy_variant_b_decision(
        analysis=analysis,
        leading_span=leading_span,
        leading_word=leading_word,
        spacy_token=spacy_token,
    )

    if decision.promoted and leading_word is not None:
        force_leading_verb(word=leading_word, lemma=decision.lemma)
        stanza_nlp.processors["depparse"].process(analysis.doc)

    return replace(
        analysis,
        diagnostics=[*analysis.diagnostics, decision.diagnostic(sentence)],
        override_events=[*analysis.override_events, decision.event(sentence)],
        token_diagnostics={
            **analysis.token_diagnostics,
            **({0: [decision.diagnostic(sentence)]} if decision.promoted else {}),
        },
    )


def apply_benepar_preterminal_decision(
    analysis: StanzaAnalysis,
    benepar_preterminal: str,
    sentence: SentenceInput,
    stanza_nlp: Any,
) -> StanzaAnalysis:
    leading_word = analysis.words[0] if analysis.words else None
    leading_span = analysis.word_spans[0] if analysis.word_spans else None
    decision = benepar_preterminal_decision(
        analysis=analysis,
        benepar_preterminal=benepar_preterminal,
        leading_span=leading_span,
        leading_word=leading_word,
    )

    if decision.promoted and leading_word is not None:
        force_leading_verb(word=leading_word, lemma=decision.lemma)
        stanza_nlp.processors["depparse"].process(analysis.doc)

    return replace(
        analysis,
        diagnostics=[*analysis.diagnostics, decision.diagnostic(sentence)],
        override_events=[*analysis.override_events, decision.event(sentence)],
        token_diagnostics={
            **analysis.token_diagnostics,
            **({0: [decision.diagnostic(sentence)]} if decision.promoted else {}),
        },
    )


def first_exact_spacy_token(doc: Any, span: Optional["FixturePart"]) -> Optional[Any]:
    if span is None:
        return None

    matches = [
        token
        for token in doc
        if int(token.idx) == span.start and int(token.idx) + len(str(token.text)) == span.end
    ]

    return matches[0] if len(matches) == 1 else None


def spacy_variant_b_decision(
    analysis: StanzaAnalysis,
    leading_span: Optional["FixturePart"],
    leading_word: Optional[Any],
    spacy_token: Optional[Any],
) -> LeadingPosOverrideDecision:
    stanza_pos = "" if leading_word is None else str(getattr(leading_word, "upos", ""))
    spacy_pos = "" if spacy_token is None else str(spacy_token.pos_)
    spacy_tag = "" if spacy_token is None else str(spacy_token.tag_)
    spacy_verb_form = spacy_verb_forms(spacy_token)
    imperative_consistent = spacy_imperative_consistent(spacy_token)
    competing_finite_root = has_competing_finite_main_clause_root(analysis=analysis)
    promoted = (
        leading_word is not None
        and stanza_pos != "VERB"
        and spacy_pos == "VERB"
        and imperative_consistent
        and not competing_finite_root
    )
    reason = (
        "promoted"
        if promoted
        else (
            "abstained-span"
            if spacy_token is None
            else (
                "abstained-stanza-verb"
                if stanza_pos == "VERB"
                else (
                    "abstained-spacy-nonverb"
                    if spacy_pos != "VERB"
                    else (
                        f"abstained-spacy-verbform-{verb_form_label(spacy_verb_form)}"
                        if not imperative_consistent
                        else "abstained-competing-finite-root"
                    )
                )
            )
        )
    )

    return LeadingPosOverrideDecision(
        benepar_preterminal="missing",
        code="promoted" if promoted else "abstained",
        competing_finite_root=competing_finite_root,
        imperative_gate_rejects=[],
        lemma=base_lemma(spacy_token=spacy_token, stanza_word=leading_word),
        mode="spacy-variant-b",
        promoted=promoted,
        reason=reason,
        span=leading_span,
        spacy_pos=spacy_pos or "missing",
        spacy_tag=spacy_tag or "missing",
        spacy_text="" if spacy_token is None else str(spacy_token.text),
        spacy_verb_form=spacy_verb_form,
        stanza_pos=stanza_pos or "missing",
        stanza_text="" if leading_word is None else str(leading_word.text),
    )


def benepar_preterminal_decision(
    analysis: StanzaAnalysis,
    benepar_preterminal: str,
    leading_span: Optional["FixturePart"],
    leading_word: Optional[Any],
) -> LeadingPosOverrideDecision:
    stanza_pos = "" if leading_word is None else str(getattr(leading_word, "upos", ""))
    competing_finite_root = has_competing_finite_main_clause_root(analysis=analysis)
    candidate = (
        leading_word is not None and stanza_pos != "VERB" and benepar_preterminal == "VB"
    )
    gate_rejects = (
        imperative_gate_rejects(
            analysis=analysis,
            competing_finite_root=competing_finite_root,
            leading_word=leading_word,
            stanza_pos=stanza_pos,
        )
        if candidate
        else []
    )
    promoted = (
        candidate
        and not gate_rejects
    )
    reason = (
        "promoted"
        if promoted
        else (
            "abstained-span"
            if leading_span is None
            else (
                "abstained-stanza-verb"
                if stanza_pos == "VERB"
                else (
                    "abstained-benepar-non-vb"
                    if benepar_preterminal != "VB"
                    else (
                        f"abstained-imperative-gate-{gate_rejects[0]}"
                        if gate_rejects
                        else "abstained-unknown"
                    )
                )
            )
        )
    )

    return LeadingPosOverrideDecision(
        benepar_preterminal=benepar_preterminal or "missing",
        code="promoted" if promoted else "abstained",
        competing_finite_root=competing_finite_root,
        imperative_gate_rejects=gate_rejects,
        lemma=base_lemma(spacy_token=None, stanza_word=leading_word),
        mode="benepar-preterminal",
        promoted=promoted,
        reason=reason,
        span=leading_span,
        spacy_pos="missing",
        spacy_tag="missing",
        spacy_text="",
        spacy_verb_form=[],
        stanza_pos=stanza_pos or "missing",
        stanza_text="" if leading_word is None else str(leading_word.text),
    )


noun_class_ambiguity_upos = {"ADJ", "NOUN", "PROPN"}


def imperative_gate_rejects(
    analysis: StanzaAnalysis,
    competing_finite_root: bool,
    leading_word: Optional[Any],
    stanza_pos: str,
) -> list[str]:
    return (
        []
        if leading_word is None
        else [
            *([] if stanza_pos in noun_class_ambiguity_upos else [f"original-upos-{stanza_pos}"]),
            *([] if not competing_finite_root else ["competing-finite-root"]),
            *(
                []
                if not has_copular_nonverbal_root(analysis=analysis)
                else ["copular-nonverbal-root"]
            ),
            *(
                []
                if not has_nominal_of_pp_sole_complement(
                    analysis=analysis,
                    leading_word=leading_word,
                )
                else ["nominal-of-pp-sole-complement"]
            ),
        ]
    )


nonverbal_predicate_upos = {"ADJ", "NOUN", "PRON", "PROPN"}


def has_copular_nonverbal_root(analysis: StanzaAnalysis) -> bool:
    roots = [word for word in analysis.words if is_root_word(word)]

    return any(
        str(getattr(root, "upos", "")) in nonverbal_predicate_upos
        and has_cop_child(analysis=analysis, word=root)
        for root in roots
    )


def has_cop_child(analysis: StanzaAnalysis, word: Any) -> bool:
    return any(
        deprel_base(child) == "cop"
        for child in children_of(analysis=analysis, word=word)
    )


def has_nominal_of_pp_sole_complement(analysis: StanzaAnalysis, leading_word: Any) -> bool:
    return (
        not has_direct_object_child(analysis=analysis, word=leading_word)
        and len(of_pp_children(analysis=analysis, word=leading_word)) > 0
    )


def has_direct_object_child(analysis: StanzaAnalysis, word: Any) -> bool:
    return any(
        deprel_base(child) in {"dobj", "iobj", "obj"}
        for child in children_of(analysis=analysis, word=word)
    )


def of_pp_children(analysis: StanzaAnalysis, word: Any) -> list[Any]:
    return [
        child
        for child in children_of(analysis=analysis, word=word)
        if deprel_base(child) in {"nmod", "obl"}
        and has_of_case_child(analysis=analysis, word=child)
    ]


def has_of_case_child(analysis: StanzaAnalysis, word: Any) -> bool:
    return any(
        deprel_base(child) == "case" and word_text(child).lower() == "of"
        for child in children_of(analysis=analysis, word=word)
    )


def children_of(analysis: StanzaAnalysis, word: Any) -> list[Any]:
    parent_id = word_id(word)

    return [
        child
        for child in analysis.words
        if word_head(child) is not None and word_head(child) == parent_id
    ]


def word_id(word: Any) -> Optional[int]:
    value = getattr(word, "id", None)

    return int(value) if isinstance(value, int) else None


def word_head(word: Any) -> Optional[int]:
    value = getattr(word, "head", None)

    return int(value) if value is not None else None


def deprel_base(word: Any) -> str:
    return str(getattr(word, "deprel", "")).split(":", maxsplit=1)[0].lower()


def word_text(word: Any) -> str:
    lemma = str(getattr(word, "lemma", ""))
    text = str(getattr(word, "text", ""))

    return lemma or text


def spacy_verb_forms(spacy_token: Optional[Any]) -> list[str]:
    if spacy_token is None:
        return []

    return [str(value) for value in spacy_token.morph.get("VerbForm")]


def spacy_imperative_consistent(spacy_token: Optional[Any]) -> bool:
    if spacy_token is None or str(spacy_token.pos_) != "VERB":
        return False

    verb_forms = set(spacy_verb_forms(spacy_token))
    blocked_forms = {"Ger", "Part"}

    return bool(
        verb_forms.isdisjoint(blocked_forms)
        and (str(spacy_token.tag_) == "VB" or "Inf" in verb_forms)
    )


def verb_form_label(verb_forms: Sequence[str]) -> str:
    return "missing" if not verb_forms else "-".join(verb_forms)


def has_competing_finite_main_clause_root(analysis: StanzaAnalysis) -> bool:
    return any(
        index > 0 and is_root_word(word) and is_finite_verbish(word)
        for index, word in enumerate(analysis.words)
    )


def is_root_word(word: Any) -> bool:
    head = getattr(word, "head", None)

    return head is not None and int(head) == 0


def is_finite_verbish(word: Any) -> bool:
    morph = stanza_morph(getattr(word, "feats", None))
    upos = str(getattr(word, "upos", ""))

    return upos in {"AUX", "VERB"} and (
        morph.get("VerbForm") == "Fin" or "Tense" in morph
    )


def base_lemma(spacy_token: Optional[Any], stanza_word: Optional[Any]) -> str:
    spacy_lemma = "" if spacy_token is None else str(spacy_token.lemma_).lower()
    stanza_lemma = "" if stanza_word is None else str(getattr(stanza_word, "lemma", "")).lower()
    text = "" if stanza_word is None else str(stanza_word.text).lower()

    return next((value for value in [spacy_lemma, stanza_lemma, text] if value), "")


def force_leading_verb(word: Any, lemma: str) -> None:
    word.upos = "VERB"
    word.xpos = "VB"
    word.feats = "Mood=Imp|Person=2|VerbForm=Fin"
    word.lemma = lemma


@dataclass(frozen=True)
class StanzaEntity:
    end: int
    start: int
    type: str


def stanza_entities(doc: Any) -> list[StanzaEntity]:
    entities = []

    for entity in getattr(doc, "entities", []) or []:
        entity_type = getattr(entity, "type", None)
        start = getattr(entity, "start_char", None)
        end = getattr(entity, "end_char", None)

        if isinstance(entity_type, str) and isinstance(start, int) and isinstance(end, int):
            entities.append(StanzaEntity(end=end, start=start, type=entity_type))

    return entities


def stanza_sentence(
    sentence: SentenceInput,
    analysis: StanzaAnalysis,
    constituency: object,
    diagnostics: Sequence[JsonObject] = (),
) -> JsonObject:
    return {
        "constituency": constituency,
        "diagnostics": [
            *stanza_sentence_diagnostics(sentence=sentence, spans=analysis.spans),
            *diagnostics,
            *analysis.diagnostics,
        ],
        "id": sentence.id,
        **({"leadingPosOverride": list(analysis.override_events)} if analysis.override_events else {}),
        "text": sentence.text,
        "tokens": [
            stanza_token(
                StanzaTokenInput(
                    diagnostics=analysis.token_diagnostics.get(index, []),
                    index=index,
                    ner=entity_type_for(
                        analysis.word_spans[index] if index < len(analysis.word_spans) else None,
                        analysis.entities,
                    ),
                    span=analysis.word_spans[index] if index < len(analysis.word_spans) else None,
                    word=word,
                )
            )
            for index, word in enumerate(analysis.words)
        ],
    }


def stanza_sentence_diagnostics(
    sentence: SentenceInput, spans: Sequence[object]
) -> list[JsonObject]:
    return (
        []
        if len(spans) <= 1
        else [
            {
                "code": "linguistics.worker.multiple_sentences",
                "message": f"Input {sentence.id} produced {len(spans)} Stanza sentences.",
                "severity": "warn",
            }
        ]
    )


def stanza_word_spans(sentence_text: str, stanza_sentence: Any) -> list[FixturePart]:
    spans: list[FixturePart] = []

    for token in stanza_sentence.tokens:
        token_start = int(getattr(token, "start_char", 0))
        token_end = int(getattr(token, "end_char", token_start))
        cursor = token_start

        for word in token.words:
            text = str(word.text)
            start = sentence_text.find(text, cursor, token_end)
            if start < 0:
                start = cursor
            end = min(start + len(text), token_end)
            spans.append(FixturePart(text=text, start=start, end=end))
            cursor = end

    return spans


def stanza_token(input: StanzaTokenInput) -> JsonObject:
    word = input.word
    span = (
        input.span if input.span is not None else FixturePart(text=str(word.text), start=0, end=0)
    )
    head = getattr(word, "head", None)
    head_index = None
    if head is not None and head != 0:
        head_index = int(head) - 1

    token = {
        "deprel": str(getattr(word, "deprel", "")),
        "head": head_index,
        "index": input.index,
        "lemma": str(getattr(word, "lemma", None) or word.text),
        "morph": stanza_morph(getattr(word, "feats", None)),
        "pos": str(getattr(word, "upos", "")),
        "span": {
            "end": span.end,
            "start": span.start,
        },
        "tag": str(getattr(word, "xpos", None) or getattr(word, "upos", "")),
        "text": str(word.text),
    }

    if input.ner is not None:
        token["ner"] = input.ner
    if input.diagnostics:
        token["diagnostics"] = list(input.diagnostics)

    return token


@dataclass(frozen=True)
class StanzaTokenInput:
    diagnostics: Sequence[JsonObject]
    index: int
    ner: Optional[str]
    span: Optional[FixturePart]
    word: Any


def entity_type_for(
    span: Optional[FixturePart], entities: Sequence[StanzaEntity]
) -> Optional[str]:
    if span is None:
        return None

    for entity in entities:
        if entity.start < span.end and span.start < entity.end:
            return entity.type

    return None


def stanza_morph(value: object) -> JsonObject:
    if not isinstance(value, str) or value == "_":
        return {}

    morph: JsonObject = {}
    for item in value.split("|"):
        if "=" not in item:
            continue
        key, item_value = item.split("=", 1)
        morph[key] = item_value

    return morph


def stanza_benepar_sentence(
    sentence: SentenceInput,
    analysis: StanzaAnalysis,
    doc: object,
) -> JsonObject:
    constituency = checked_constituency_for_benepar_doc(
        doc=doc,
        expected_leaves=len(analysis.words),
        sentence=sentence,
    )

    return stanza_sentence(
        sentence=sentence,
        analysis=analysis,
        constituency=constituency.constituency,
        diagnostics=constituency.diagnostics,
    )


@dataclass(frozen=True)
class ConstituencyResult:
    constituency: object
    diagnostics: Sequence[JsonObject]


def benepar_doc_from_stanza(analysis: StanzaAnalysis, vocab: Any) -> object:
    from spacy.tokens import Doc

    doc = Doc(
        vocab,
        words=[str(word.text) for word in analysis.words],
        spaces=spaces_for(analysis.word_spans),
    )
    for index, token in enumerate(doc):
        token.is_sent_start = index == 0

    return doc


def spaces_for(spans: Sequence[FixturePart]) -> list[bool]:
    return [
        (spans[index + 1].start if index + 1 < len(spans) else span.end) > span.end
        for index, span in enumerate(spans)
    ]


def checked_constituency_for_benepar_doc(
    doc: object,
    expected_leaves: int,
    sentence: SentenceInput,
) -> ConstituencyResult:
    constituency = constituency_for_benepar_doc(doc)
    parse = constituency.get("parse") if isinstance(constituency, dict) else None
    actual_leaves = ptb_leaf_count(parse) if isinstance(parse, str) else None

    return (
        ConstituencyResult(constituency=constituency, diagnostics=[])
        if actual_leaves == expected_leaves
        else ConstituencyResult(
            constituency=None,
            diagnostics=[
                {
                    "code": "linguistics.worker.constituency_token_mismatch",
                    "message": (
                        f"Input {sentence.id} produced {actual_leaves!s} constituency leaves "
                        f"for {expected_leaves!s} Stanza tokens."
                    ),
                    "severity": "warn",
                }
            ],
        )
    )


def constituency_for_benepar_doc(doc: Any) -> object:
    spans = list(doc.sents)
    span = spans[0] if spans else doc[:]

    return constituency_for(span)


def first_preterminal_for_benepar_doc(doc: Any) -> str:
    constituency = constituency_for_benepar_doc(doc)
    parse = constituency.get("parse") if isinstance(constituency, dict) else None

    return first_preterminal_for_parse(parse) if isinstance(parse, str) else ""


def first_preterminal_for_parse(parse: str) -> str:
    from nltk.tree import Tree  # type: ignore[import-untyped]

    return first_preterminal_for_tree(Tree.fromstring(parse))


def first_preterminal_for_tree(tree: object) -> str:
    if isinstance(tree, str):
        return ""

    children = list(tree)

    if len(children) == 1 and isinstance(children[0], str):
        return str(tree.label())

    return next(
        (
            label
            for label in (first_preterminal_for_tree(child) for child in children)
            if label
        ),
        "",
    )


def ptb_leaf_count(parse: str) -> int:
    from nltk.tree import Tree  # type: ignore[import-untyped]

    return len(Tree.fromstring(parse).leaves())


def multiple_sentence_diagnostics(
    sentence: SentenceInput, spans: Sequence[object]
) -> list[JsonObject]:
    return (
        []
        if len(spans) <= 1
        else [
            {
                "code": "linguistics.worker.multiple_sentences",
                "message": f"Input {sentence.id} produced {len(spans)} spaCy sentences.",
                "severity": "warn",
            }
        ]
    )


def spacy_token(input: SpacyTokenInput) -> JsonObject:
    token = input.token
    head_index = input.token_ids.get(int(token.head.i))
    start = int(token.idx)

    return {
        "deprel": str(token.dep_),
        "head": None if token.head == token else head_index,
        "index": int(token.i),
        "lemma": str(token.lemma_),
        "morph": dict(token.morph.to_dict()),
        "pos": str(token.pos_),
        "span": {
            "end": start + len(str(token.text)),
            "start": start,
        },
        "tag": str(token.tag_),
        "text": str(token.text),
    }


@dataclass(frozen=True)
class SpacyTokenInput:
    token: Any
    token_ids: Mapping[int, int]


def constituency_for(span: object) -> object:
    extension = getattr(span, "_", None)
    parse_string = getattr(extension, "parse_string", None)

    return None if parse_string is None else {"format": "ptb", "parse": str(parse_string)}


def fixture_sentence(sentence: SentenceInput) -> JsonObject:
    parts = fixture_parts(sentence.text)

    return {
        "constituency": {
            "format": "ptb",
            "parse": fixture_parse(parts),
        },
        "diagnostics": [],
        "id": sentence.id,
        "text": sentence.text,
        "tokens": [
            fixture_token(FixtureTokenInput(index=index, part=part, root=index == 0))
            for index, part in enumerate(parts)
        ],
    }


def fixture_parts(text: str) -> list[FixturePart]:
    return [
        FixturePart(text=match.group(0), start=match.start(), end=match.end())
        for match in re.finditer(r"\w+|[^\w\s]", text, re.UNICODE)
    ]


@dataclass(frozen=True)
class FixturePart:
    text: str
    start: int
    end: int


def fixture_token(input: FixtureTokenInput) -> JsonObject:
    punct = re.fullmatch(r"[^\w\s]", input.part.text, re.UNICODE) is not None

    return {
        "deprel": "punct" if punct else ("root" if input.root else "dep"),
        "head": None if input.root else 0,
        "index": input.index,
        "lemma": input.part.text.lower(),
        "morph": {},
        "pos": "PUNCT" if punct else "X",
        "span": {
            "end": input.part.end,
            "start": input.part.start,
        },
        "tag": "." if punct else "XX",
        "text": input.part.text,
    }


@dataclass(frozen=True)
class FixtureTokenInput:
    index: int
    part: FixturePart
    root: bool


def fixture_parse(parts: Sequence[FixturePart]) -> str:
    children = " ".join(f"(TOK {escape_ptb(part.text)})" for part in parts)

    return f"(S {children})"


def escape_ptb(value: str) -> str:
    return value.replace("(", "-LRB-").replace(")", "-RRB-")


def version_for(package: str) -> str:
    try:
        return metadata.version(package)
    except metadata.PackageNotFoundError:
        return "unknown"


if __name__ == "__main__":
    raise SystemExit(main())
