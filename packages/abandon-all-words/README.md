# @everything-dies/abandon-all-words

Private package for the emerging `abandon-all-words` product surface. The library currently exposes
internal building blocks plus one provisional debug command. The broader consumer CLI/config surface
is still intentionally unlocked.

## Build

```sh
pnpm --filter @everything-dies/abandon-all-words build
pnpm --filter @everything-dies/abandon-all-words build:watch
```

## Internal APIs

These APIs are for the current implementation spine. They are exported so package-internal and
nearby integration work can compose them, not as a finalized public SDK.

- `discover(root, globs?)` returns a deterministic `DiscoveredTree` of spec paths and glossary term
  folders. It returns paths only; it does not load spec content or concern modules.
- `parseSpec(path)` reads one Markdown spec and returns a `ParsedSpec` made from `@aaw/markdown`
  structure plus `@aaw/prose-ast` v1 statement ASTs.
- `parseSpecDocument(document)` is the pure in-memory form of `parseSpec`.
- `compileCascade(ancestry, options?)` folds glossary-folder ancestry into an `EffectiveConfig`.
  Handlers remain opaque data; the fold does not import MSW, Playwright, or concern modules.

## Provisional Probe Command

The only CLI command surface today is provisional:

```sh
abandon-all-words probe --url http://127.0.0.1:5173
```

For the existing external e2i handshake, the source-path shim still works after a build:

```sh
node ../abandon-all-words/packages/abandon-all-words/src/cli.mjs --url http://127.0.0.1:5173
```

That legacy form is normalized to `probe` internally so the consumer does not need to change while
the package settles.
