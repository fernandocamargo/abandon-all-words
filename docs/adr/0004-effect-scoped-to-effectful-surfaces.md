# Effect-TS: Available, Scoped to Effectful Surfaces (refines ADR-0002)

**Status:** Accepted — Fernando, 2026-06-25. Refines
[ADR-0002](0002-do-not-adopt-effect-ts-repo-wide.md).

## Context

ADR-0002 declined repo-wide Effect, kept the pure deterministic core framework-agnostic, and named a
re-evaluation trigger: adopt Effect at the runtime/dispatch layer _if_ Playwright/execution develops
substantial concurrency, resource-lifecycle, cancellation, timeout, and retry needs — scoped behind
a runtime adapter, not colouring the pure core.

The any-English pipeline (step 04) now has exactly those needs: parallel worker pools (spaCy
multiprocessing + Node `worker_threads`), resource lifecycle for the ephemeral container +
subprocess / binary tools (spaCy / benepar / ACE), batch IO, retries, and typed failures at tool
boundaries. Meanwhile the coding conventions had drifted toward "EffectTS as much as possible,"
which overstated the position.

## Decision

**Effect is available, but picked only for specific effectful surfaces — never for stylistics.**

- **Use Effect where the effect is real:** pipeline/runtime orchestration, worker concurrency,
  resource lifecycle (container, subprocess, binary tools), batch IO, cancellation/timeout/retry,
  and typed failures at those boundaries.
- **Not in the pure core.** AST transforms stay plain, synchronous, deterministic functions ("same
  inputs, same outputs, stable hashes"). No Effect runtime, no ceremony, for pure logic.
- **Pure data utilities are not "Effect adoption."** `pipe`/`flow` and pure helpers (Effect's
  `Array`/ `Option` _or_ Ramda) may be used as plain utilities — but don't pull the Effect runtime
  (`Effect<A,E,R>`, layers, fibers) into pure code just to use them.
- **Ancillary concerns use the marketshare leader, not an Effect wrapper.** The CLI uses
  **commander**, not `@effect/cli` — the CLI's real effects (file IO, subprocess) live in the
  engine, where Effect is warranted.
- **Archived `packages/aaw` remains historical** — its local `Result` style (per ADR-0002) was not
  force-migrated before archival.

## Consequences

- The TypeScript convention's Effect section is tuned to this boundary ("specific surfaces, never
  stylistics").
- Error handling: typed failures via Effect's `E` channel _only where Effect is already used_; pure
  code surfaces failures as values / diagnostics (no `throw`), consistent with ADR-0002's `Result`
  style.
- This **refines** ADR-0002 (same spirit — Effect scoped, pure core protected); it does not overturn
  it.
