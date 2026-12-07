# What the words establish

## Case 01. Recover a draft

Both statements in [the fixture](../examples/recover-a-draft.md) are valid instructions. The second
adds a selection criterion, but the application could sort by different timestamps. A test author
and a developer can agree on the words and still disagree about the resulting action.

Run the [README walkthrough](../README.md#try-the-sentence-pair). The structural parser emits
`prose-ast/v1` with these statement nodes. Offsets are zero-based, with an exclusive end.

| Input line | Node kind  | Text                      | Source span |
| ---------- | ---------- | ------------------------- | ----------- |
| 3          | `Sentence` | Restore the draft.        | `[19, 37)`  |
| 5          | `Sentence` | Restore the latest draft. | `[39, 64)`  |

Slicing the original Markdown at those spans recovers the statements verbatim. This run establishes
traceability through structural parsing. It does not choose a draft or produce a browser action.

For the execution milestone, give a synthetic app two drafts whose edit and save order disagree.
Bind an explicit phrase such as “most recently saved” and show the selected draft and the source
line in the result. Leave “latest” unresolved and show a source-linked diagnostic before any action
runs. Both behaviors are targets for the first execution slice.

## A design we chose not to ship

We investigated whether a deep grammar could settle disagreements between parsers. Sentence
acceptability, syntactic structure, and the action an application should take are separate
questions. We kept typed dependency links and diagnostics in the parser. Grammar arbitration is
outside the current design.

Evaluators compare output to reference labels after parsing. A
[regression test](../packages/cli/test/parse.test.ts) injects wrong output and checks that the
evaluator counts it. The [research roadmap](roadmap.md#language-research) describes how to build and
report a fresh evaluation with publishable inputs.

## Explore the implementation

- [TypeScript entry points](../packages/abandon-all-words/src/index.ts) expose discovery, parsing,
  and glossary handler composition.
- [Parser schema](../prose-ast/04-any-english/schema-v1.md) describes the v1 document and store.
- [Roadmap](roadmap.md) tracks open questions about bindings, state, and evaluation.

After `pnpm build`, pass test files directly to Node 24:

```sh
node --test 'packages/*/dist/test/**/*.test.js'
```
