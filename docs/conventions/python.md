# Python conventions

For the linguistic tools (spaCy / benepar / ERG wrappers) bundled into the `@aaw/cli` container.
**Docs are the source of truth; lint is the teeth** — code must pass ruff + mypy and be
ruff-formatted.

## Style

- **Format: `ruff format`** (Black-compatible) — enforced.
- **Lint: `ruff check`** with a strict ruleset (pyflakes, pycodestyle, isort, bugbear,
  comprehensions, simplify) — must pass.
- **Types: full type hints + `mypy --strict`** (or pyright). No untyped public functions.

## Functional-leaning, _Pythonically_

- **Comprehensions over loops** (`[f(x) for x in xs if p(x)]`, generator expressions, dict/set
  comprehensions). Don't dogmatically ban loops the way TS does — comprehensions are the idiom.
- **Pure functions**; avoid mutation where it's natural; small, single-purpose functions.
- **IO at the edges.** The tools are subprocess / JSON-in-JSON-out boundaries — keep transforms
  pure, side effects at the boundary. Batch with `nlp.pipe`, not Python loops, for the spaCy work.

## Naming

- `snake_case` for functions/variables, `PascalCase` for classes, `UPPER_SNAKE` for constants (PEP
  8). **Single verbs; no domain prefixes** — the module carries the namespace.

## Determinism

- Pin tool + model versions; deterministic settings (spaCy model pinned; any LLM at temperature 0 /
  fixed seed) — the CI-batch must reproduce byte-identically.

## Gate

`ruff check` + `ruff format --check` + `mypy` pass — part of every slice's acceptance gate.
