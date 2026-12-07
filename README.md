# Abandon All Words

A reader pauses a library hold while they're away. When they resume it, the system quietly puts them
at the back of the queue. The clerk at the holds desk knows they were promised their place. The
reader has already waited six weeks. The automated test checks for "Return successful" and passes.

**The people who know the software should own the tests.** Abandon All Words is building a way for
them to write those tests in ordinary Markdown. A clerk could write down the lending rule, decide
what would prove it, and change the test when the policy changes. The same file would be what
colleagues review and what the test system runs.

**Status:** You can parse that file today and trace each statement back to its source. Connecting
those statements to actions and assertions and running the journey in Playwright is still in design.

**[Read the fundamentals](docs/FUNDAMENTALS.md)** for the full case for author-owned tests, the
architecture, and the language research behind it.

**[Read a full example spec](examples/store/retry-cancellation-without-double-refund.spec.md)** to
see what an operations specialist could write when a lost reply makes a refund look like it failed.

## What the holds desk would write

Here is the proposed authoring experience for a fictional circulation system.

```md
# A paused hold keeps its place

Two copies of the atlas are out on loan. Nobody has a copy waiting for pickup. Here is the waiting
list before the first copy comes back:

| Place | Library card | Hold   |
| ----- | ------------ | ------ |
| 1     | 410          | Paused |
| 2     | 520          | Active |
| 3     | 630          | Active |

## While the first reader is away

- Check in copy 1 of the atlas and open the pickup list.
- Copy 1 should be waiting for card 520.

## When the first reader comes back

- Resume the hold for card 410. Leave card 630 on the waiting list.
- Check in copy 2 of the atlas and open the pickup list.
- Copy 2 should be waiting for card 410.
```

The third reader belongs in this test. Without card 630, a system that quietly moved the paused
reader to the back could still give them the second copy. Both checks would pass. The pickup list
matters because it tells the clerk who can collect the book. A confirmation that a copy was checked
in says nothing about who can collect it.

## Who owns what

In the proposed workflow, the holds team owns the rule, the order of events, and what counts as
proof. They could add a case where **both** of the first two holds are paused and expect card 630 on
the pickup list. A colleague could review that change by reading the waiting list and the expected
card number. Neither should need to read a browser script to find out what they just agreed to.

Developers still do the work that requires knowledge of the application. They supply reusable
bindings that set up a waiting list, check in a particular copy, resume a hold, and assert which
card the pickup list shows **for that copy**. If the pickup screen is redesigned but the policy
stays the same, the developer repairs the binding and the clerk's example still stands.

**The real test is who writes the next scenario.** Can the holds team add the two-paused-holds case,
or change the policy in an existing case, using bindings the team already has? If each new example
needs a developer to translate another paragraph into another test, we haven't transferred
ownership. We've added a handoff.

## What a failure should tell you

Suppose the pickup list shows card 630 for the second copy. A useful failure points to the author's
sentence, **"Copy 2 should be waiting for card 410."** It reports what the list actually showed. The
team can investigate a failed policy check without first decoding a selector.

Now suppose the only available binding can look up a title, not a particular copy. That's a
different result. **This line could not be tested.** The runner should point to the same sentence
and stop with the missing binding identified. Treating a title lookup as proof would give the team a
false pass.

Gherkin also gives teams a way to own shared examples, using steps matched to definitions. Here the
starting point is the clerk's document: its prose, headings, and tables carry meaning without
requiring a Given/When/Then rewrite. A recording captures how to work the desk; it doesn't tell you
why the third reader matters unless someone adds that check. A freeform agent can explore the
screen; for a repeatable policy test, the team needs to know which observation counted as proof and
that it won't silently change on the next run.

## Try the sentence pair

The [draft fixture](examples/recover-a-draft.md) is deliberately small: "Restore the draft." and
"Restore the latest draft." From the repository root, with Node.js 24 and pnpm 10.12.1:

```sh
pnpm install --frozen-lockfile
pnpm build
out=$(mktemp -d)
node packages/cli/dist/src/index.js parse examples/recover-a-draft.md --out "$out"
cat "$out/recover-a-draft.prose-ast.json"
```

The JSON contains two `Sentence` nodes. Slice the original Markdown at their offsets and you get
each instruction back verbatim, including the word `latest`. That's the basis for pointing an author
to the right sentence. It doesn't establish whether "latest" means last edited or last saved, and it
doesn't restore a draft. No browser, Python, or language model is needed for this path. See the
[walkthrough and recorded evidence](docs/evidence.md) for the exact spans.

The [TypeScript library](packages/abandon-all-words/src/index.ts) also discovers specs and glossary
folders, loads handler modules, and combines inherited handlers. The separate browser probe observes
a running app by URL. After building, inspect its options or run the compiled tests:

```sh
node packages/abandon-all-words/dist/src/cli.js probe --help
node --test 'packages/*/dist/test/**/*.test.js'
```

## Help prove it

The next milestone is one source-linked action on a synthetic app **and** one instruction that stops
before acting because its meaning isn't settled. The [roadmap](docs/roadmap.md) describes the
missing connection and the research questions still open. The
[store journey](examples/store/cancel-before-shipment.md) gives a fuller authoring example across
payment and inventory.

Bring a rule from a tool you know: one a plausible test could pass for the wrong reason. Make a
fictional example and name the observation that would catch the mistake. The
[participation guide](docs/participate.md) has starting points for spec authors, test engineers,
researchers, and sponsors. See the [roadmap](docs/roadmap.md) and pick a
[first issue](docs/first-issues.md).

Maintained by [Fernando Camargo](https://github.com/fernandocamargo). Project code is licensed under
the [Apache License 2.0](LICENSE).
