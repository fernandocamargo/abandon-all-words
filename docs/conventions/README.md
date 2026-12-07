# Coding conventions

**Mandatory** for any agent (Claude, Codex, other LLMs) and any human working in this repo. **Read
before writing code.** Docs are the source of truth; **lint + formatter are the teeth.**

- [`typescript.md`](typescript.md) — FP-first; no loops/`let`/`any`; immutability; Effect; one util
  library (Ramda); aggressive destructuring; single-verb names, namespace-don't-prefix.
- [`python.md`](python.md) — ruff + mypy; comprehensions over loops; `snake_case`.

## Enforcement (the gate)

Every change must pass, and it's part of **every slice's acceptance gate**:

- **TypeScript:** `pnpm -r lint` (eslint, strict + type-checked) + `pnpm -r format:check`
  (prettier).
- **Python:** `ruff check` + `ruff format --check` + `mypy`.

**Already enforced by eslint** today: no `for`/`while`/`do`, no `let`, no `any`, `prefer-const`,
`strictTypeChecked` + `stylisticTypeChecked`.

**To add** (Codex, while wiring the workspace lint in W0): `prefer-destructuring`, and
`eslint-plugin-functional` for immutability (`immutable-data`, `prefer-readonly-type`). Plus the
chosen util library (Ramda — pending Fernando's confirmation).
