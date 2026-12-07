# What the project still needs to prove

The goal is for the people who know an application to write and own its tests. The
[store example](../examples/store/cancel-before-shipment.md) shows the kind of specification we want
an author to be able to maintain. It describes a fictional store. Its browser behavior is a design
target.

## Engineering

- **Run one source-linked action.** Match one statement to a developer-supplied action against a
  fictional app. Show the selected action and the original source line. A second, under-specified
  instruction should stop without acting and tell the author what is missing.
- **Prove that bindings save work.** Write two materially different journeys that reuse the same
  bindings. Keep the product rule and expected observation in the author-owned Markdown.
- **Connect setup and state.** Decide how a linked section contributes steps, how named resources
  resolve, and how an isolated journey receives setup and mocks. Test these decisions with an order
  spanning payment, inventory, and customer notification.

## Language research

- **Agree on what to annotate.** Start with 12 original English sentence pairs and two independent
  readers. Separate syntactic structure, possible interpretations, and decisions that require
  application context. Keep disagreements visible.
- **Measure how the parser fails.** Separate token alignment, annotation conventions, and actual
  mistakes. Keep reference labels out of the parser and prove that the scorer catches deliberate
  errors. Report confident errors and abstentions separately.
- **Test whether normalization earns its cost.** Use a fixed test set of original or
  permission-cleared cases. Compare a baseline, report improvements and regressions, and publish the
  compute or token cost. Treat exploratory examples and held-out measurements separately.

See the [contribution guide](participate.md) for a bounded way to help with each track.
