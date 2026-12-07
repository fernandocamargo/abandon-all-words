from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from collections.abc import Sequence
from contextlib import redirect_stdout
from dataclasses import dataclass
from importlib import metadata
from typing import Any, Optional, Protocol, TextIO

JsonObject = dict[str, object]

FASTCOREF_PREDICT_BATCH_SIZE = 8


@dataclass(frozen=True)
class DocumentInput:
    id: str
    text: str


@dataclass(frozen=True)
class Request:
    documents: Sequence[DocumentInput]
    request_id: str


@dataclass(frozen=True)
class Mention:
    confidence: Optional[float]
    end: int
    start: int
    text: str


@dataclass(frozen=True)
class ToolConfig:
    backend: str
    device: str
    f_coref_model: str
    fixture_mode: str
    lingmess_model: str
    maverick_model: str


class Backend(Protocol):
    def analyze(self, documents: Sequence[DocumentInput]) -> JsonObject: ...


def main(argv: Optional[Sequence[str]] = None) -> int:
    options = parse_args(argv)
    with redirect_stdout(sys.stderr):
        backend = backend_for(
            ToolConfig(
                backend=options.backend,
                device=options.device,
                f_coref_model=options.f_coref_model,
                fixture_mode=options.fixture_mode,
                lingmess_model=options.lingmess_model,
                maverick_model=options.maverick_model,
            )
        )
    stream_requests(StreamInput(stdin=sys.stdin, stdout=sys.stdout, backend=backend))

    return 0


def parse_args(argv: Optional[Sequence[str]]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="AAW raw coreference JSON-lines worker")
    parser.add_argument(
        "--backend",
        choices=["f-coref", "fastcoref", "lingmess", "maverick", "fixture"],
        default="f-coref",
    )
    parser.add_argument("--device", default=os.environ.get("AAW_COREF_DEVICE", "cpu"))
    parser.add_argument(
        "--f-coref-model",
        "--fastcoref-model",
        default="biu-nlp/f-coref",
        dest="f_coref_model",
    )
    parser.add_argument(
        "--fixture-mode",
        choices=["correct", "wrong-high", "wrong-low", "noisy-wrong-high", "low-confidence", "wrong"],
        default="correct",
    )
    parser.add_argument("--lingmess-model", default="biu-nlp/lingmess-coref")
    parser.add_argument("--maverick-model", default="sapienzanlp/maverick-mes-ontonotes")

    return parser.parse_args(argv)


def backend_for(config: ToolConfig) -> Backend:
    if config.backend == "fixture":
        return FixtureBackend(config)
    if config.backend == "maverick":
        if config.device != "cuda":
            raise ValueError(
                "Maverick is parked for local CPU/MPS runs; use f-coref or lingmess locally, "
                "or run Maverick only in a cloud/CUDA environment."
            )
        return MaverickBackend(config)
    if config.backend == "lingmess":
        return FastCorefBackend(config=config, model_kind="lingmess")

    return FastCorefBackend(config=config, model_kind="f-coref")


@dataclass(frozen=True)
class StreamInput:
    backend: Backend
    stdin: TextIO
    stdout: TextIO


def stream_requests(input: StreamInput) -> None:
    rows = (
        handle_request(line=line, backend=input.backend) for line in input.stdin if line.strip()
    )
    for row in rows:
        input.stdout.write(f"{json.dumps(row, ensure_ascii=False, sort_keys=True)}\n")
        input.stdout.flush()


def handle_request(line: str, backend: Backend) -> JsonObject:
    try:
        payload = parse_payload(line)
        with redirect_stdout(sys.stderr):
            analysis = backend.analyze(payload.documents)

        return {**analysis, "requestId": payload.request_id}
    except Exception as error:
        return {
            "diagnostics": [
                {
                    "code": "coref.worker.error",
                    "message": str(error),
                    "severity": "error",
                }
            ],
            "documents": [],
            "requestId": "unknown",
            "schemaVersion": "linguistics/coref/v0",
            "tool": {
                "backend": "error",
            },
        }


def parse_payload(line: str) -> Request:
    payload = json.loads(line)

    if not isinstance(payload, dict):
        raise ValueError("Request must be a JSON object.")

    request_id = payload.get("requestId")
    documents = payload.get("documents")

    if not isinstance(request_id, str) or not isinstance(documents, list):
        raise ValueError("Request must include requestId and documents.")

    return Request(
        documents=[document_input(value) for value in documents],
        request_id=request_id,
    )


def document_input(value: object) -> DocumentInput:
    if not isinstance(value, dict):
        raise ValueError("Document entries must be JSON objects.")

    document_id = value.get("id")
    text = value.get("text")

    if not isinstance(document_id, str) or not isinstance(text, str):
        raise ValueError("Document entries must include string id and text.")

    return DocumentInput(id=document_id, text=text)


class FixtureBackend:
    _mode: str

    def __init__(self, config: ToolConfig) -> None:
        self._mode = config.fixture_mode
        if self._mode.startswith("noisy"):
            print("fixture backend loading")

    def analyze(self, documents: Sequence[DocumentInput]) -> JsonObject:
        if self._mode.startswith("noisy"):
            print("fixture backend analyzing")

        return {
            "diagnostics": [],
            "documents": [fixture_document(document=document, mode=self._mode) for document in documents],
            "schemaVersion": "linguistics/coref/v0",
            "tool": {
                "backend": "fixture",
                "mode": self._mode,
                "versions": {},
            },
        }


class FastCorefBackend:
    _model: Any
    _tool: JsonObject

    def __init__(self, config: ToolConfig, model_kind: str) -> None:
        patch_fastcoref_attention()
        from fastcoref import FCoref, LingMessCoref  # type: ignore[import-untyped]

        model_class = LingMessCoref if model_kind == "lingmess" else FCoref
        model_name = config.lingmess_model if model_kind == "lingmess" else config.f_coref_model

        self._model = model_class(
            device=config.device,
            enable_progress_bar=False,
            model_name_or_path=model_name,
        )
        self._tool = {
            "backend": model_kind,
            "device": config.device,
            "fastcorefModel": model_name,
            "versions": {
                "fastcoref": version_for("fastcoref"),
                "spacy": version_for("spacy"),
                "torch": version_for("torch"),
                "transformers": version_for("transformers"),
            },
        }

    def analyze(self, documents: Sequence[DocumentInput]) -> JsonObject:
        analyzed_documents: list[JsonObject] = []
        for start in range(0, len(documents), FASTCOREF_PREDICT_BATCH_SIZE):
            analyzed_documents.extend(
                self._analyze_chunk(documents[start : start + FASTCOREF_PREDICT_BATCH_SIZE])
            )

        return {
            "diagnostics": [],
            "documents": analyzed_documents,
            "schemaVersion": "linguistics/coref/v0",
            "tool": self._tool,
        }

    def _analyze_chunk(self, documents: Sequence[DocumentInput]) -> Sequence[JsonObject]:
        try:
            predictions = self._model.predict(texts=[document.text for document in documents])

            return [
                coref_document(
                    clusters=[]
                    if index >= len(predictions)
                    else fastcoref_clusters(document=document, prediction=predictions[index]),
                    document=document,
                )
                for index, document in enumerate(documents)
            ]
        except Exception:
            return [self._analyze_document(document) for document in documents]

    def _analyze_document(self, document: DocumentInput) -> JsonObject:
        try:
            predictions = self._model.predict(texts=[document.text])
            prediction = predictions[0] if len(predictions) > 0 else None

            return coref_document(
                clusters=[] if prediction is None else fastcoref_clusters(document=document, prediction=prediction),
                document=document,
            )
        except Exception as error:
            return coref_error_document(document=document, error=error)


class MaverickBackend:
    _model: Any
    _tool: JsonObject

    def __init__(self, config: ToolConfig) -> None:
        patch_maverick_torch_load()
        from maverick import Maverick  # type: ignore[import-untyped]

        self._model = Maverick(
            device=config.device,
            hf_name_or_path=config.maverick_model,
        )
        self._tool = {
            "backend": "maverick",
            "device": config.device,
            "maverickModel": config.maverick_model,
            "versions": {
                "maverick-coref": version_for("maverick-coref"),
                "torch": version_for("torch"),
                "transformers": version_for("transformers"),
            },
        }

    def analyze(self, documents: Sequence[DocumentInput]) -> JsonObject:
        return {
            "diagnostics": [],
            "documents": [
                coref_document(
                    clusters=maverick_clusters(document=document, prediction=self._model.predict(document.text)),
                    document=document,
                )
                for document in documents
            ],
            "schemaVersion": "linguistics/coref/v0",
            "tool": self._tool,
        }


def patch_maverick_torch_load() -> None:
    import torch

    original = torch.load

    def patched(*args: object, **kwargs: object) -> Any:
        kwargs["weights_only"] = False

        return original(*args, **kwargs)

    torch.load = patched


def patch_fastcoref_attention() -> None:
    import fastcoref.modeling as modeling  # type: ignore[import-untyped]

    original = modeling.AutoConfig.from_pretrained

    def patched(*args: object, **kwargs: object) -> Any:
        config = original(*args, **kwargs)
        config._attn_implementation = "eager"
        config._attn_implementation_internal = "eager"

        return config

    modeling.AutoConfig.from_pretrained = patched


def fixture_document(document: DocumentInput, mode: str) -> JsonObject:
    alice = mention_for(document.text, "Alice")
    bob = mention_for(document.text, "Bob")
    she = mention_for(document.text, "She")
    pronoun = she if she is not None else mention_for(document.text, "her")
    cluster = fixture_cluster(mode=mode, alice=alice, bob=bob, pronoun=pronoun)

    return coref_document(
        clusters=[] if cluster is None else [cluster],
        document=document,
    )


def fixture_cluster(
    alice: Optional[Mention],
    bob: Optional[Mention],
    mode: str,
    pronoun: Optional[Mention],
) -> Optional[list[Mention]]:
    if pronoun is None:
        return None

    if mode in ["wrong", "wrong-high", "noisy-wrong-high"] and bob is not None:
        return [
            bob,
            Mention(
                confidence=0.95,
                end=pronoun.end,
                start=pronoun.start,
                text=pronoun.text,
            ),
        ]

    if mode in ["low-confidence", "wrong-low"] and bob is not None:
        return [
            bob,
            Mention(
                confidence=0.3,
                end=pronoun.end,
                start=pronoun.start,
                text=pronoun.text,
            ),
        ]

    if alice is None:
        return None

    return [alice, pronoun]


def mention_for(text: str, value: str) -> Optional[Mention]:
    match = re.search(rf"\b{re.escape(value)}\b", text)

    return (
        None
        if match is None
        else Mention(confidence=1.0, end=match.end(), start=match.start(), text=match.group(0))
    )


def fastcoref_clusters(document: DocumentInput, prediction: Any) -> list[list[Mention]]:
    clusters = prediction.get_clusters(as_strings=False)

    return [
        [
            Mention(
                confidence=fastcoref_confidence(
                    prediction=prediction,
                    reference=cluster[0],
                    span=span,
                ),
                end=int(span[1]),
                start=int(span[0]),
                text=document.text[int(span[0]) : int(span[1])],
            )
            for span in cluster
            if valid_span(document.text, int(span[0]), int(span[1]))
        ]
        for cluster in clusters
        if cluster
    ]


def fastcoref_confidence(prediction: Any, reference: object, span: object) -> Optional[float]:
    if reference == span:
        return 1.0

    try:
        return sigmoid(float(prediction.get_logit(span_i=reference, span_j=span)))
    except Exception:
        return None


def maverick_clusters(document: DocumentInput, prediction: Any) -> list[list[Mention]]:
    if not isinstance(prediction, dict):
        return []

    offsets = prediction.get("clusters_char_offsets")
    texts = prediction.get("clusters_text_mentions")
    if not isinstance(texts, list):
        texts = prediction.get("clusters_char_text")

    if not isinstance(offsets, list):
        return []

    return [
        [
            mention
            for mention in [
                maverick_mention(
                    mention_text=mention_text_at(texts=texts, cluster_index=cluster_index, mention_index=mention_index),
                    span=span,
                    text=document.text,
                )
                for mention_index, span in enumerate(cluster)
            ]
            if mention is not None
        ]
        for cluster_index, cluster in enumerate(offsets)
        if isinstance(cluster, list)
    ]


def maverick_mention(
    mention_text: Optional[str],
    span: object,
    text: str,
) -> Optional[Mention]:
    if (
        not isinstance(span, (tuple, list))
        or len(span) != 2
        or not isinstance(span[0], int)
        or not isinstance(span[1], int)
    ):
        return None

    start = span[0]
    raw_end = span[1]
    end = normalized_maverick_end(
        mention_text=mention_text,
        raw_end=raw_end,
        start=start,
        text=text,
    )

    return (
        None
        if not valid_span(text, start, end)
        else Mention(confidence=None, end=end, start=start, text=text[start:end])
    )


def mention_text_at(texts: object, cluster_index: int, mention_index: int) -> Optional[str]:
    if not isinstance(texts, list) or cluster_index >= len(texts):
        return None

    cluster = texts[cluster_index]

    if not isinstance(cluster, list) or mention_index >= len(cluster):
        return None

    mention = cluster[mention_index]

    return mention if isinstance(mention, str) else None


def normalized_maverick_end(
    mention_text: Optional[str],
    raw_end: int,
    start: int,
    text: str,
) -> int:
    if mention_text is not None and text[start:raw_end] == mention_text:
        return raw_end

    if mention_text is not None and text[start : raw_end + 1] == mention_text:
        return raw_end + 1

    return raw_end + 1


def coref_document(document: DocumentInput, clusters: Sequence[Sequence[Mention]]) -> JsonObject:
    return {
        "clusters": [
            [mention_json(mention) for mention in cluster]
            for cluster in clusters
            if len(cluster) > 1
        ],
        "diagnostics": [],
        "id": document.id,
        "text": document.text,
    }


def coref_error_document(document: DocumentInput, error: Exception) -> JsonObject:
    return {
        "clusters": [],
        "diagnostics": [
            {
                "code": "coref.worker.document_error",
                "message": str(error),
                "severity": "error",
            }
        ],
        "id": document.id,
        "text": document.text,
    }


def mention_json(mention: Mention) -> JsonObject:
    return {
        **({} if mention.confidence is None else {"confidence": mention.confidence}),
        "end": mention.end,
        "start": mention.start,
        "text": mention.text,
    }


def valid_span(text: str, start: int, end: int) -> bool:
    return 0 <= start < end <= len(text)


def sigmoid(value: float) -> float:
    return 1 / (1 + math.exp(-max(-60, min(60, value))))


def version_for(distribution: str) -> str:
    try:
        return metadata.version(distribution)
    except metadata.PackageNotFoundError:
        return "unknown"


if __name__ == "__main__":
    exit_code = main()
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(exit_code)
