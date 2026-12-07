# TypeScript conventions

Mandatory for any agent (Claude, Codex, others) and human working on the TS code. **Docs are the
source of truth; eslint is the teeth** — code must lint and be prettier-formatted (see
[`README.md`](README.md)).

## Functional-first

- **Pure functions.** Same input → same output, no observable side effects. Push IO, mutation,
  randomness, and time to the edges — or model them with Effect.
- **Immutability.** Never mutate. `const` only, `readonly` on fields/arrays, build new values with
  spread / structural updates. _(Enforced: no `let`. To add: eslint-plugin-functional
  `immutable-data`.)_
- **Composition.** Build behaviour by composing small functions — `pipe(x, f, g)` / `flow(f, g)`.
  Write **data-last** functions so they compose.
- **Currying.** Prefer curried, data-last functions (Effect's `Function`, Ramda's auto-curry, or
  write them curried) so partial application + composition are natural.
- **No loops.** `for`/`while`/`do` are banned _(enforced)_. Use `map`/`filter`/`reduce`/`flatMap`,
  recursion, or Effect's `Array`.
- Small, single-purpose functions and modules.

```ts
// DON'T                                   // DO
let total = 0;
const total = items.reduce((n, i) => n + i.qty, 0);
for (const i of items) total += i.qty;

const out = [];
const out = items.filter(active).map(toRow);
for (const i of items) {
  if (active(i)) out.push(toRow(i));
}
```

## EffectTS — available, scoped to effectful surfaces (not stylistics)

Effect is **available, but picked only for specific effectful surfaces — never for stylistics or
stack-coherence.** ([ADR-0004](../adr/0004-effect-scoped-to-effectful-surfaces.md).)

- **Use Effect where the effect is real:** async/IO, **typed failures** (instead of `throw`),
  resource lifecycle, dependency injection (the `R` channel), concurrency / worker pools,
  retries/scheduling — i.e. the pipeline/runtime layer.
- **Not in the pure core.** AST transforms stay plain, synchronous, deterministic functions. **Don't
  wrap pure logic in Effect** — that's ceremony.
- **Pure data utilities are not "Effect adoption."** `pipe`/`flow` and pure helpers (Effect's
  `Array`/ `Record`/`Option` _or_ Ramda) are fine **as plain utilities** — but don't pull the Effect
  runtime (`Effect<A,E,R>`, layers, fibers) into pure code just to use them.
- **Ancillary concerns use the marketshare leader, not an Effect wrapper** (the CLI uses
  `commander`, not `@effect/cli`).
- **Errors as values:** typed `E` channel _where Effect is used_; elsewhere surface failures as
  values/diagnostics (no `throw`).

## Supportive utility library

- For general data work Effect doesn't cover, use **one** library to stay DRY and aesthetic:
  **Ramda** (auto-curried, data-last, immutable, ESM-clean, composes with `pipe`). _Decided by
  Fernando — standardize on Ramda; the previous `lodash-es` usage has been swapped out._
- Don't hand-roll what a util already gives you (`groupBy`, `uniq`, `zip`, `partition`, …).

## Dependencies — lean on leading libraries, own the domain

- **Don't reinvent the wheel.** For ancillary concerns (CLI, arg-parsing, logging, config, HTTP,
  process orchestration), use the **marketshare-leading, consolidated** library — robustness over a
  hand-rolled version. Owned code is reserved for **the domain**: the human-spec → Playwright bridge
  and AST precision, not infrastructure.
- Pick the **marketshare leader** for the concern — e.g. the CLI uses **`commander`**, _not_
  `@effect/cli` (don't couple an ancillary layer to Effect for style;
  [ADR-0004](../adr/0004-effect-scoped-to-effectful-surfaces.md)). Still **one** util lib (Ramda);
  Effect's _pure_ data modules are fine too.
- Bridge external best-of-breed tools **as data** (subprocess/stdio, or a native binary) rather than
  porting them (see `prose-ast/04-any-english/plan.md` → _Language bridge & binaries_).

## Strictness — High Bar, No Escape Hatches

- **`any` is banned** (lint errors). A rare exception needs **Fernando's explicit approval** plus an
  inline justification.
- **Suppression directives are banned** — `@ts-ignore` / `@ts-nocheck` / `@ts-expect-error`,
  `eslint-disable*` — they fail the gate. One lands **only with Fernando's approval** (scoped and
  justified). Never silence the tooling to get green.
- **Stdlib safety uses `@total-typescript/ts-reset`** (`JSON.parse` / `res.json()` → `unknown`,
  `.filter(Boolean)` narrows). Narrow, don't cast.
- `tsconfig.base.json` runs the full strict set: `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedModules`, and the rest of the
  strict flags.

## Destructuring (aggressive)

- Destructure parameters, objects, and arrays at the point of use _(to add:
  `prefer-destructuring`)_.
- For functions with >2 inputs, take a **single options object** and destructure it, not positional
  args.

```ts
// DO
const fuse = ({ doc, tools }: FuseInput) => ...
const { root, source: { path } } = ast;
```

## Naming — JavaScript-idiomatic

- **Single verbs** for functions: `parse`, `fuse`, `tokenize`, `from`, `of`, `make`. Not
  `parseTheDocumentIntoTokens`.
- **Namespace; don't prefix.** Group related functions/types under a namespace (a module, or
  `export const X = { … }`) like Effect's `Array.map`. **The namespace carries the domain — never
  repeat it in the member name.**

```ts
// DON'T                          // DO  (namespace carries the domain)
type ProseAstNode = { … }         type Node = { … }            // -> ProseAst.Node
type ProseAstEdge = { … }         type Edge = { … }            // -> ProseAst.Edge
function parseProseAst() {}        const parse = () => …        // -> proseAst.parse()
```

> The current `packages/prose-ast` types (`ProseAstNode`, `ProseAstEdge`, …) violate this — rename
> to `Node`/`Edge`/… under the `ProseAst` namespace during the any-English rebuild.

- `camelCase` values/functions, `PascalCase` types + namespaces. **No Hungarian notation, no domain
  prefixes.** Named exports — no default exports.

## Types

- **No `any`** _(enforced)_ — use `unknown` + narrowing, or a precise type. Strict + type-checked
  eslint is on.
- Prefer `readonly`, precise unions, `as const` for literals. Use `import type` for type-only
  imports.

## Imports

- **Three groups, in this order, each separated by a blank line:**
  1. **3rd-party** — Node builtins (`node:*`) + external packages,
  2. **local** — workspace packages (the `@aaw/*` alias scope),
  3. **relative** — `./`, `../`.

  Alphabetize within each group. _(Enforced via `eslint-plugin-import` `import/order` with
  `newlines-between: "always"` and a `pathGroups` entry for the workspace scope.)_

  ```ts
  import { readFile } from "node:fs/promises"; // 3rd-party (builtin)
  import { pipe } from "effect"; // 3rd-party (external)

  import { sectionize } from "@aaw/markdown/tree/sectionize"; // local (workspace)

  import { fuse } from "./fuse.js"; // relative (same family)
  ```

- **Prefer absolute (alias) imports over relative.** Cross-module imports use the `@aaw/<pkg>/…`
  tsconfig alias — **never** climb with `../../`. _(Enforced: `eslint-plugin-import`
  `no-relative-parent-imports`, or `no-restricted-imports` blocking `../*`.)_
- **Exception — same family:** `./sibling` (same directory / closely-related files) stays relative;
  reaching _up and over_ (`../`) does not.
