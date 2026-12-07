# Abandon All Words

## The people who know the software should own the tests

An order is cancelled. The confirmation appears. The test passes.

The customer split the payment between a gift card and a debit card. The store returned the whole
amount to the gift card. Support knows why this matters. So does the customer, who cannot use store
credit to pay their rent. The test knew only to look for “Order cancelled.”

Give the support specialist the test. Let them write that each part of the payment must return to
its original method. Let them name the evidence they'd accept, review the next person's edit, and
read the failure when it breaks. The engineer still connects the test to the application. The
specialist gets to decide what the application owes the customer.

That is the ambition of Abandon All Words. Product owners, support staff, operators, designers, QA
specialists, and anyone else who knows a product should be able to write and maintain its behavior
tests in ordinary Markdown. Their document should remain the thing the team reviews and the source
the test system uses. A glossary and reusable bindings give the words a meaning the application can
execute.

> **Would the author recognize the reason this test passed or failed?**

That's the standard. A test that passes for the wrong reason can leave a policy broken for months. A
report that points to a line and says what it could not establish gives the author a chance to fix
the test.

**Status.** The source-preserving parser, typed linguistic representation, and glossary handler
composition work today. The layer that binds statements to actions and assertions and runs complete
browser journeys is still in design. The examples below describe the intended author experience. The
[quick start](../README.md#try-the-sentence-pair) runs against this checkout.

- [Why ownership matters](#why-ownership-matters)
- [What people write and maintain](#what-people-write-and-maintain)
- [How a document becomes a test](#how-a-document-becomes-a-test)
- [Follow one sentence from source to result](#follow-one-sentence-from-source-to-result)
- [What a result owes the author](#what-a-result-owes-the-author)
- [What teams need to run it safely](#what-teams-need-to-run-it-safely)
- [The language research](#the-language-research)
- [What we will prove first](#what-we-will-prove-first)
- [Engineering notes](#engineering-notes)

## Why ownership matters

### The handoff changes which things get tested

The person who implemented a feature knows the paths the code already handles. The person who uses
the feature every day knows when those paths are insufficient. The support specialist knows what a
customer tried before filing a complaint. The operator knows why an item already on its way to the
carrier can't be put back on the shelf when an order is cancelled. Both kinds of knowledge belong in
the suite.

Today, a rule can travel from a conversation to a ticket, from the ticket to acceptance criteria,
and from those criteria to a browser script. At each step, specifics can disappear. Months later a
product owner changes the rule in the manual, and an engineer revises a test that uses different
words. Both changes can look right in isolation. The two records can silently disagree.

A versioned Markdown journey keeps the rule, the example, and the expected observation together. A
new rule can start as a failing example before the feature exists. When someone changes the policy,
a reviewer can see the change in ordinary language and understand its effect on the test. The
resulting body of examples also becomes a manual for the product's edge cases, the part of the
product few manuals describe well.

### The next scenario is the economic test

If developers must translate each new Markdown paragraph into a one-off test, the project adds a
handoff and calls it ownership. We need to prove that a modest set of bindings serves many examples.
After a team has bound payment, cancellation, refund, and stock, a domain expert should be able to
add an authorization-only case or change the expected treatment of a damaged item using those same
capabilities. New product capabilities may still require new bindings.

The split should hold over time. If the checkout screen moves, the developer updates the binding. If
the refund policy changes, the person responsible for that rule updates the spec and its expected
outcomes. In both cases the test shows where the words came from and what they resolved to.

### Where this sits among testing practices

Acceptance test-driven development, Specification by Example, and behavior-driven development all
give teams a way to make expectations concrete and review them together. Gherkin is one way to do
that. Abandon All Words takes the Markdown document as its authoring surface so a team can use
paragraphs, lists, tables, and links in the same file. A browser recording is useful evidence of the
steps somebody took. The spec also names the outcome that made those steps worth testing. Generated
test code can be useful for inspection or migration. The authoritative example stays in the author's
words when that code is revised or regenerated.

## What people write and maintain

### A journey belongs to its author

Consider this illustrative journey for a fictional store. It shows a split-tender refund in addition
to the [order-cancellation example](../examples/store/cancel-before-shipment.md) used by the
structural tests.

```md
# Cancel an unshipped order paid with two methods

## Starting point

The order is packed and has no tracking number. Payment has been captured.

| Payment method | Amount |
| -------------- | ------ |
| Gift card      | €8     |
| Debit card     | €20    |

## Cancel the order

- Open the order and cancel it before it ships.
- Wait until the cancellation is shown in order history.

## Expected outcome

- The refund shows €8 returned to the gift card and €20 returned to the debit card.
- The order is no longer waiting to be shipped.
```

The numbers make a full refund to the wrong method detectable. The starting point distinguishes
captured charges from holds that can be released without a refund. The expected outcome names where
to look and what to check there. A real team could decide that the history screen is insufficient
evidence and require the refund record as well. That decision belongs in the spec or in a binding
the team can inspect and review.

A journey can use a paragraph to explain a rule, an ordered list to describe interactions, a table
to provide data or cases, and links to refer to named sections and reusable routines. Each form
carries different information. A table row can scope which item a command applies to. A paragraph
can introduce an entity that the next sentence refers to as “it.” An instruction such as “Fill the
cancellation details” can refer to a linked section whose rows are inputs. Following Markdown links
for execution is a design concern. A reference link should be able to remain a reference, and a link
that expands a routine needs an explicit, explainable place in the resulting sequence.

### What a realistic journey looks like

Read
[Retry a cancellation without refunding twice](../examples/store/retry-cancellation-without-double-refund.spec.md)
as if a support specialist handed it to you. The payment provider accepts the first refund request,
but the reply never reaches the store. A retry should finish the cancellation without sending a
second payment. “Refund completed” is only an intermediate observation. The author asks to see
exactly one refund for each payment method in the provider's records, one unit returned to stock,
and one cancellation email.

The spec leaves the implementation to the engineers. They can simulate a lost reply, reuse the
binding that reads order history, and provide an observation for each outcome. The author can review
the payment table, choose when to retry, and decide what would count as a false pass. A future
report could point directly to the refund expectation and show that the debit card received two €20
refunds. That tells the author which rule failed.

This is the most complete authoring example. The
[simpler cancellation journey](../examples/store/cancel-before-shipment.md) isolates linked form
data and row-scoped actions, while [Recover a draft](../examples/recover-a-draft.md) reduces the
language problem to one word. All three are Markdown inputs the structural parser can read. Browser
execution of the store journeys remains a design target.

### A business rule can have more than one example

The retry scenario tells a story. A decision table is better when the point is to see how one change
in the starting state changes the outcome. A fictional store could write this next to the
cancellation journey:

```md
# What cancelling an unshipped order does to its payment

Use the [unshipped order](#unshipped-order) as the starting point for each row. Cancel the order.
Check what happened to the money on its original payment method.

| Payment before cancellation | What the payment record must show  | What must not happen       |
| --------------------------- | ---------------------------------- | -------------------------- |
| Not yet authorized          | No payment activity                | A charge or refund appears |
| Authorized, not captured    | The authorization was released     | A charge or refund appears |
| Captured                    | A refund returned the captured sum | The money stays with us    |

## Unshipped order

- The order is packed and has no tracking number.
- The order is still in the shipping queue.
```

In the middle row, a refund is a bug even though it sounds like a good outcome. The store never
collected the money. In the last row, releasing a hold is not enough. This is the kind of
distinction that gets lost if a developer translates every row to “the order was cancelled.” Each
row needs its own starting state, observation, and verdict. How a table marks a set of independently
executable cases is a design question. The example is not a promise that every Markdown table is a
test.

Authors should also be able to describe how a workflow proceeds when things go wrong: a provider
accepts a request but never answers, an upload rejects one row, or a stale form has to be reopened.
“The reply never reaches the store” is a condition the spec author can reason about. A mock
response, a seeded record, or a simulated connection failure is the engineering team's choice.

### Let the glossary explain the product

A glossary is where a team explains the terms an author can rely on, in words the whole team can
review. The proposed format uses headings, prose, optional aliases, examples, and links. An author
should be able to add a concept without assigning an opaque ID or writing frontmatter. For example:

```md
# Payment authorization

A hold on the customer's available funds before payment is captured.

Aliases: card hold, authorized payment

## Relationships

- Precedes [Captured payment](../captured-payment/index.md): capture turns the hold into a charge.
- Compared with [Refund](../refund/index.md): release lifts a hold, while refund returns a charge.

## Spec-writing notes

- Say whether payment was authorized or captured.
- For a split payment, name the amount for each payment method.
```

A relationship describes business meaning. It has a direction and a reason. Labels like “kind of,”
“requires,” “falls back to,” and “overrides” can be useful where that meaning exists. A label
deserves a place in the glossary when it is natural for authors and useful for review. One link per
relationship usually makes the reason easier to understand.

A term index can derive stable keys, lookup values, aliases, and linked relationships from source
paths and headings. Finding “card hold” as an alias is evidence about vocabulary. Deciding that a
particular occurrence refers to a state to arrange, a value to compare, or a label to read is
interpretation. A phrase may have several candidates in different contexts. The system should retain
those candidates and their source spans until it can justify a decision.

“Open Refunds,” “Wait for the refund,” and “The refund must be €20” can use the same product
vocabulary for three purposes: a navigation target, a readiness condition, and a monetary assertion.
A lookup can tell us that a heading or alias matched. To go further, we need the sentence, its
surrounding section, and the operations the application supports. If two glossary entries use the
same alias, the author should be able to see both candidates and the links that led to them.
Changing the link or making a scope explicit is better than asking everyone to memorize an invisible
precedence rule.

### Let developers connect meaning to the application

Technical bindings are reusable contracts. A store engineer can define how to arrange a captured
payment, cancel an order, read a refund breakdown, or wait for a confirmation. The binding resolves
a semantic request to the application's locators, routes, fixture data, or observers. An explicit
wait such as “until the cancellation is shown in order history” states the condition. The binding
decides how to observe it.

Keep glossary Markdown readable by product contributors. Choose the backing resource in a reviewable
technical file. The same setup instruction may use seeded data locally, a mock service in CI, or a
browser routine in a test environment. Changes to the fulfillment mechanism should preserve the
product meaning that the author can inspect.

### What a first team would set up

Start with one product area, a glossary small enough to read, and a handful of reusable
capabilities. A project might organize them like this. The filenames illustrate ownership, not a
required configuration format.

```text
specs/
  orders/
    cancel-an-unshipped-order.md
    retry-a-cancellation.md
glossary/
  payments/
    authorization.md
    captured-payment.md
    refund.md
test-support/
  bindings/
    orders.ts
    payments.ts
  fixtures/
    packed-order.ts
```

The support specialist writes the first cancellation example with QA. Engineering provides bindings
that arrange the order, perform the cancellation, and observe the payment record. The next author
adds the captured-versus-authorized cases without editing those bindings. If the team has to write a
bespoke adapter for every new row, it has learned something useful: the binding is at the wrong
level, or the authoring surface hasn't earned its keep.

The adoption test runs in both directions. Move a button without changing the product rule and
repair only the binding. Then change which charges a cancellation must return and repair only the
spec. The review should show why each edit was necessary. Neither role should need to maintain a
second description of the same rule.

## How a document becomes a test

The design keeps evidence about the words, accepted interpretation, and application execution
separate. Knowing where a sentence appears or how it was parsed gives us evidence about what it
could mean. An executable plan additionally needs an accepted meaning and a way to verify it against
the application.

| Stage              | What it owns                                                                                        | What exists in this repository                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Discover           | Find specs and glossary folders under a configured root. Keep paths and ancestry.                   | `discover`                                                                                                   |
| Read and parse     | Preserve Markdown structure, source positions, and statement boundaries.                            | `parseSpec`, `parseSpecDocument`, and the CLI's `parse`                                                      |
| Analyze language   | Represent syntax and source-aligned diagnostics so later stages can inspect them.                   | The v1 document and store, linguistic workers, and evaluators                                                |
| Load and compose   | Load handlers supplied by the consuming application and fold a term's inherited configuration.      | `loadCascadeLayers` and `compileCascade`                                                                     |
| Interpret          | Match a statement to a permitted operation, resolve its arguments, and explain the choice.          | Proposed visitor and binding layer                                                                           |
| Execute and report | Order accepted steps, run them against an isolated application, and trace observations to the spec. | Proposed journey runtime. The current browser probe takes a URL and can observe a running app independently. |

The [TypeScript entry point](../packages/abandon-all-words/src/index.ts),
[parser CLI](../packages/cli/src/index.ts), and
[v1 schema](../prose-ast/04-any-english/schema-v1.md) show the actual interfaces. Treat the examples
of future behavior in this document as design material. The install and parser commands for the
present checkout are in the [README](../README.md#try-the-sentence-pair).

### Source and language are different layers

The Markdown layer should be able to answer what text is on line 14, which heading contains it, and
which table cell or list item gives it scope. Those are facts about the source. POS tags,
dependencies, phrase boundaries, and coreference are analyses of the text. An accepted assertion
adds another kind of fact, namely what the team agreed the application must show. Keeping these
layers separate lets an author contest an interpretation without losing the source evidence.

Preserve paths, line and column information, offsets, and source ranges as far into the pipeline as
possible. Rendered text and original Markdown can have different lengths around links, code, and
formatting. A round trip should be tested where the mapping claims to be exact. Prefer portable
paths when deriving a source identity from the project root. Pair that identity with input and
content hashes so changed words can invalidate decisions and cached artifacts.

Use stable typed records and validated inputs across boundaries. Keep validation internals behind
parse helpers. The rich v1 document and the normalized store serve different access patterns. The
document carries syntax, spans, and diagnostics. The store offers navigation and indexes. Neither
one by itself specifies what an application should do.

### Configuration by location and configuration by reference

Setup inherited by location and glossary resources resolved by reference solve different problems.
Under the proposed spec tree, a journey under a signed-in section inherits an ordered setup routine.
That routine should express the required starting state. The technical binding chooses how to
produce it. Run inherited setup from outermost to innermost and then run the journey. Reuse a
referenced routine by replaying its steps in an isolated run; persisted state may later speed that
up where it preserves the same behavior.

A statement about a refund can also refer to the glossary's refund term. That term's own folder
ancestry determines which resources or handlers apply. The implemented fold can compose loaded
handlers in leaf-first order and expose their origins. Its generic configuration merge also supports
nearby values overriding inherited ones. These capabilities are building blocks. The format for
authoring bindings and setup routines, and the exact way several referenced terms combine, are still
design work.

The scope boundary matters. A lookup needs an explicit root, and a test run should retain the setup
the author expects even when a smaller set of tests is selected. If two definitions compete or a
local override changes the binding, make the winning choice and its origin visible. The structure
should grow when a new need appears. A team shouldn't have to create a whole tree of configuration
before its first example.

### Interpretation and execution are separate contracts

The proposed interpretation step matches patterns against structure and resolved terms. Consider
“Wait for the refund” versus “The refund should include the gift card.” Both mention a refund. One
supplies a readiness condition and the other asserts something about the result. Knowing that
`refund` matches a glossary term gives a binding a useful argument. It does not choose the operation
or supply a missing assertion.

Keep core intent kinds small and generic. Product-specific meaning can travel in typed,
source-backed arguments. A storefront may have dozens of refund rules without requiring a new core
intent kind for each rule. Useful categories include setup, state, actions, assertions, captures,
waits, and dependencies. Include polarity and direction in the contract where they matter. “Do not
release the stock” and “release the stock” cannot be interchangeable because their words are close.

The extension design allows consumers to contribute candidates, validations, mappings, and handlers
at the relevant stage. Match specificity, precedence, and conflicts should be inspectable. A useful
trace says which bindings considered a sentence, which matched, why a particular one was chosen, and
what arguments it received. Have extensions return typed results and diagnostics so the framework
can validate them and record provenance. Concrete handles such as locators, promises, or browser
instances belong to the runtime.

Start with source order. Represent meaningful dependencies and waits explicitly enough to explain
why an action runs, waits, or cannot run. A linked setup routine may contribute steps, and a step
may capture a value a later assertion uses. Detect cycles, missing prerequisites, and unresolved
waits with a source pointer. Running independent branches concurrently is an optimization to
consider after the sequential meaning and isolation are clear.

The intended normal path is to produce a plan in memory and register it with a test runner. Use
Playwright as the initial browser target and a consumer-owned mocking adapter where needed. Vite or
other integration tooling can help consumers without owning the core model. Exported JSON, generated
previews, and match traces are useful for debugging, auditing, and migration. They should be
reproducible and traceable to the spec. Teams shouldn't need to check in generated test or fixture
code to run an ordinary journey.

## Follow one sentence from source to result

In the retry example, the author says that the payment provider's records must show
[exactly one completed refund per payment method](../examples/store/retry-cancellation-without-double-refund.spec.md#expected-outcome).
That expectation is deliberately stronger than “Refund completed.” Here is what the proposed
pipeline would have to establish before it could count the scenario as a pass.

1. **Keep the evidence.** Anchor the assertion to its list item and keep the link to the original
   payment table. Retain the identity of the order introduced in setup and the two rows that give
   the amounts. A table header describes a column; it is not a check to execute.
2. **Resolve the claim.** “Exactly one” applies separately to each payment method. “Completed”
   excludes pending or failed refunds. “For the amounts in the original payment” refers to the rows
   in the linked table. Neither a count of one across the whole order nor a total of €28 is
   sufficient on its own.
3. **Choose a binding that can observe it.** A binding that reads order history can establish the
   workflow reached “Refund completed.” It cannot establish how many refunds the payment provider
   recorded. If no approved binding can read that evidence, the runner must report that it could not
   check the expectation. It must not substitute a screen it knows how to read.
4. **Preserve the sequence.** The retry follows “Refund status unknown.” The observation of the
   refund records follows completion and reload. The two waits name observable conditions. A fixed
   sleep is not evidence that either condition happened.
5. **Compare and report.** These are two different checks, for the gift card and the debit card. The
   reader should be able to see which check failed without opening a trace or reading the
   implementation of a selector.

For example, a future report might look like this. This is a design sketch, not current CLI output.

```text
BEHAVIOR FAILED · Retry a cancellation without refunding twice
examples/store/retry-cancellation-without-double-refund.spec.md:31

Expected: exactly one completed refund per original payment method.
Observed: gift card €8 once; debit card €20 twice.
Evidence: payment provider's records for this test order, after the retry.
```

“The refund is correct” should stop earlier. A reviewer might mean the sum, the destination, the
count, or all three. The project should be able to show the competing readings and ask which one
matters. A test author may choose a narrower check on purpose. The system cannot make that choice on
their behalf.

### Review the interpretation before it can run

A useful review answers ordinary questions. Which order does “it” refer to? Did that phrase mean to
wait for a result or to assert it? Which price or amount came from which table row? What binding can
establish that the answer is right? A reviewable plan needs to retain those answers alongside the
original words, even if a browser never opens.

A saved approval should apply to a particular sentence in context. If the author changes “exactly
one” to “at least one,” the earlier approval is no longer evidence. An alias pointing to a different
concept, a changed table, or a binding with a new meaning can invalidate it too. One proposed model
is to record the accepted reading, its source, the versions and configuration that affected it, and
why it won over alternatives. The review format is open; the point is that the tool must be able to
say what the reviewer approved.

The plan can represent the prerequisites as links between steps. A first runner can follow them in a
stable order and still report which step was blocked and by what. That gives a later editor or
visualizer enough information to explain a journey without becoming a second authoring surface.

## What a result owes the author

An approval marker, a green check, and a confidence score are only useful when a reader knows what
was checked. The result should distinguish at least these cases.

| Result           | The question it answers                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------- |
| Passed           | What did the test observe, and why did it satisfy the author's expectation?               |
| Behavior failed  | Which expectation was checked, and what did the application show instead?                 |
| Could not check  | What wording, reference, setup, or binding remains unresolved? Did the runner act at all? |
| Execution failed | Which bound step ran into a runner, network, fixture, or timing problem?                  |

For a mismatched refund, the report should quote the expected outcome and show the actual amounts.
For an unknown binding, it should point to the same sentence and name the missing capability. A
failure in the test system has a different owner from a failed product rule. An author should be
able to tell the two apart from the first line of the report.

Diagnostics should carry the source, stage, severity, stable code, and relevant provenance. When
available, give the reader a repair suggestion. During authoring, partial results and competing
interpretations can be useful. In a verification run, unresolved meaning that affects the verdict
should prevent the scenario from passing. Keep the refuse-to-guess behavior visible in CI as well as
in local authoring.

Determinism starts with predictable source processing and explicit accepted bindings. A repeated run
should not quietly choose a new meaning for an unchanged sentence. Cache or review artifacts against
a stable source identity, schema, and input versions. If choices are pinned, the source content and
relevant configuration should be part of the key so edits can invalidate them. Browser repeatability
also depends on the environment, fixtures, clocks, and external services. An explainable plan is a
prerequisite for reproducibility and a separate property from it.

## What teams need to run it safely

| Material              | Where it belongs                                            | Who can use it                                            |
| --------------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| Journeys and glossary | Markdown owned by the consuming project                     | People who write and review the product examples          |
| Bindings and fixtures | Reviewed technical files with an explicit invocation root   | The engineering team and the configured test runtime      |
| Accepted test plan    | An inspectable projection tied to source and input versions | The reviewer and runner, until the relevant inputs change |
| Runtime evidence      | A test report or a retained debug artifact                  | Authorized readers under the team's retention policy      |

An application module can run code as soon as it is loaded. Treat configured binding and fixture
modules like any other trusted test code. Opening a Markdown file should not be enough to import
code, send its contents to a remote service, or approve a side effect. A runner should use a known
environment and isolated test data. Checking a refund in a fixture store does not authorize creating
one against a live account.

A local preview should be able to show a partially interpreted spec without loading a browser or
taking an action. A CI run should verify only the accepted plan and fail when missing evidence would
otherwise lead to a false pass. Source, accepted interpretations, and observed effects should be
separately inspectable. A snapshot of the plan helps a reviewer; it does not prove that the
application behaved as expected.

Keep the default execution path free of remote language requests. If a team opts into remote advice,
it should know which fragments of the spec and glossary are sent, what is removed, and what can be
retained. Use explicit scope, bounded context, timeouts, and a local-only option. Do not treat
provider output as instructions to run. Reports and debug exports deserve the same care: a
screenshot or network trace can expose data that was never present in the spec.

## The language research

### Grammar, interpretation, and action answer different questions

“Restore the latest draft” can be grammatical, readily parsed, and still ambiguous about which draft
to restore. Equally, a terse menu instruction may be usable to a human in context even if a general
parser mislabels its opening verb. A deep grammar can contribute evidence about structure or
acceptability. It cannot infer an application's business contract from an isolated sentence. The
project needs to measure what each layer contributes rather than make a single accuracy claim.

There are at least three tasks to evaluate. The first is whether source structure and linguistic
analysis are faithful. The second is whether the tool found and justified an interpretation using
the evidence and application bindings. The third is whether the executed action or observation
actually reflects that interpretation. A correct parse can still lead to an incorrect action. A
shallower parse can be sufficient for a narrow, well-specified binding. Record that distinction.

### What a useful evaluation looks like

Start with original, permission-cleared examples and independent reference judgments. A minimal pair
lets us vary one thing at a time. A longer journey and a held-out sample tell us whether the same
policy survives different authors, domains, and writing styles. Include negative examples, genuinely
underspecified ones, and cases where annotators disagree. Keep exploratory examples separate from
evidence used to evaluate a design.

- Separate boundary mismatches, scheme disagreements, and real analysis errors. A change in the
  parser and a change in the scoring convention must be visible as different changes.
- Keep reference labels out of the system under evaluation. Inject a deliberately wrong output to
  prove the evaluator counts it as wrong.
- Report accuracy, confident errors, and abstentions separately. Include denominators and
  inspectable counterexamples, especially for instructions that are common in specs and rare in
  general writing.
- Test stability on paraphrases whose expected behavior is genuinely the same. Add contrast cases
  where an extra word must change the result or force clarification.
- For any optional advisory or normalization stage, compare with the baseline on the same held-out
  data. Publish changed outcomes, regressions, and the cost of the comparison. A null result can be
  a reason to keep the simpler path.

A pilot can start with a page of passages that invite reasonable disagreement. Ask annotators
independently to mark the span, name the competing readings, and say whether the intended check is
determinate in context. Record which evidence changed their judgment: a heading, a nearby sentence,
a glossary definition, a table row, or none of those. Agreeing that a verb is imperative is a
different outcome from agreeing which action it denotes. Don't collapse them in the score.

| Contrast                                                 | What it probes                                        |
| -------------------------------------------------------- | ----------------------------------------------------- |
| “Open refunds.” / “Open refunds are excluded.”           | An imperative verb versus an adjective in a subject   |
| “Wait for the refund.” / “Check the refund has arrived.” | A readiness condition versus an assertion             |
| “Refund each payment once.” / “Refund the order once.”   | What the quantifier and count apply to                |
| “Cancel it before shipping.” after two orders are named  | Whether the referent can be recovered or is ambiguous |

Score early on what matters to an author: whether the intended claim survives, what the system can
safely check, and how much work it takes to repair a rejected reading. The goal is not to maximize
the number of sentences that produce a plan. The goal is for more of the plans that do run to test
what their authors meant, with a useful explanation for the rest.

Advisory can propose an alias, a reading, or a missing dependency. It can help authors see what
their phrasing leaves open. Suggestions become relevant to execution only after checks or review
accept them, with enough provenance to reproduce the decision. For local and CI checks, prefer
bounded, reproducible inputs and an offline path. Remote processing should be an explicit choice
with a documented data boundary. Specs, glossary entries, user data, screenshots, traces, and
network payloads can all carry material that must stay local or be redacted. Keep credentials
outside author-owned source.

The [evidence page](evidence.md) shows a real source-span result and explains the limits of deep
grammar as an arbiter. The
[participation guide](participate.md#linguists-and-research-collaborators) describes the first
annotation pilot. Its purpose is to learn what readers agree on and where a rubric needs work before
making coverage claims.

## What we will prove first

Two demonstrations answer different questions.

1. **Complex language with execution stubbed.** Use a decision table for captured payments,
   authorization-only cases, and shipped orders. Include a linked setup and row-scoped behavior.
   Preserve the source structure, represent candidate readings, and surface ambiguity. This probes
   the analysis before a real application or real money is involved.
2. **Real execution with simple language.** Give a fictional app a small set of explicit actions.
   Run one journey using a reusable binding and trace the observed result to the original line. Show
   a second underspecified instruction stopping before any action runs. Then let a domain expert
   write another scenario with the same bindings. This tests the ownership claim.

We still need to decide how authors and developers see the accepted plan, how patterns should be
written and ordered, how aliases and context disambiguate a term, and which dependency syntax a
reader can recognize in ordinary Markdown. We also need to define diagnostic policy for authoring
versus verification, and the boundary of the first isolated browser runtime. These are product and
research questions. They need concrete cases and evidence before the public interfaces settle.

The scope is user journeys whose behavior can be bound and recognized. Existing hand-written tests,
engineering judgment, accessibility work, and code review all retain their role. We expect to add
capabilities where they earn their place across more than one example. The first release should
demonstrate that one team can write tests that verify the right thing for the right reason.

If you know a rule that a plausible test could pass for the wrong reason, write a fictional example
and tell us what would catch the mistake. If you study language, challenge a reading or help us
design an honest evaluation. If you can sponsor compute, help fund one measured comparison with a
public result. Start with the [open work](first-issues.md) or [how to participate](participate.md).

## Engineering notes

### Interfaces to design against

The consuming application should own its specs, glossary, bindings, and fixtures. Start with paths
to those inputs and keep the resolved configuration inspectable. Candidate configuration includes
discovery globs, binding roots, browser project, fixture and mock policy, diagnostic strictness,
cache and report destinations, and any optional advisory provider. Introduce fields as examples need
them. The current packages are workspace packages. A published install command and a runner
configuration are future integration decisions.

| Boundary                                | What the receiving layer needs                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Source reader to parser                 | Portable source identity, original text, and positions.                                                         |
| Parser and vocabulary to interpretation | Source-backed grammatical structure, glossary matches, conflicting candidates, active context, and diagnostics. |
| Interpretation to plan                  | Validated operation and arguments, accepted meaning, source reference, and any wait or dependency information.  |
| Plan to runtime                         | Ordered steps or explicit dependencies, approved bindings, and isolated access to the application.              |
| Runtime to report                       | Observed value or state, expectation, and the source and binding that produced the check.                       |

For each boundary, decide who owns the data, when it is produced, which failures can be retried, and
which evidence must survive reporting. The data flowing between stages should stay usable outside
the browser. A test author should be able to inspect why a plan was rejected before a test
environment is started.

### Extension and review

Different stages need different kinds of extensions. A vocabulary resolver can add candidate terms.
A normalization hook can propose a reading. A validator can accept, reject, or ask for
clarification. A handler can perform a bound action or collect an observation. Hooks can match typed
kinds, specific argument shapes, or structural patterns. How to write those patterns in the public
API is open.

Prefer stage-specific inputs and structured outputs over a single callback that can do anything. If
a hook proposes changing a canonical artifact, the framework should validate the proposed change and
record who made it. If two accept competing readings, the trace should make the conflict reviewable.
A reviewed choice could be pinned to its source and inputs, then invalidated when the spec, relevant
vocabulary, or binding changes. The persistence format and review workflow are still open.

### Tests for the tool itself

1. Unit-test Markdown structure, offsets and ranges, and schema boundaries without a browser or paid
   provider.
2. Test glossary ancestry, binding precedence, ambiguous matches, and the explanation that comes
   back with each decision.
3. Use independent annotations and negative controls for interpretation. Keep fixtures and
   integration outputs traceable to their source and provenance.
4. Test isolated execution against a fictional app. Include a regression in the app, an unsupported
   instruction, and a failure in the test environment. Their reports should be distinguishable.
5. Test exports separately from normal execution. An inspection artifact should agree with the
   accepted plan and should never become a second source of truth.

Keep the first decisions small enough to test. Record choices about the runner, mock adapters,
artifact schemas, and provider access once a concrete example exposes the tradeoff. The
[roadmap](roadmap.md) is where those decisions turn into work.
