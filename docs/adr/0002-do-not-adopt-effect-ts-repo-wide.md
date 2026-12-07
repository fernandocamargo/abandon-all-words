# Do Not Adopt Effect-TS Repo-Wide

AAW will not adopt Effect-TS as a repo-wide foundation, because the core of the system is pure,
synchronous, deterministic data transformation whose value is "same inputs, same outputs, stable
hashes." Effect does not improve that core enough to justify ceremony, framework weight, and a
learning tax.

Typed failure handling still matters. The project will use a small local `Result<Success, Failure>`
type at effectful boundaries, starting with advisory provider and parse failures becoming
diagnostics instead of uncaught throws. This keeps the pure core and artifact schemas
framework-agnostic and aligns with the existing validation-result style.

Effect may be re-evaluated later for the runtime/dispatch layer only if Playwright/MSW execution
develops substantial concurrency, resource lifecycle, cancellation, timeout, and retry needs. If it
is adopted there, it should stay scoped behind a runtime adapter and must not color the pure core.
