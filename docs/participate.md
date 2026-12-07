# Work with Abandon All Words

Start with the [draft recovery case](evidence.md#case-01-recover-a-draft). It gives everyone the
same question to work on. What does the sentence settle, and what must the application or author
decide?

## Spec authors and test engineers

Write a three-step journey for a fictional app. Ask a spec author and a test engineer to
independently mark the action, its target, and the expected outcome for each step. Share one step
where their answers differ, with the smallest edit that resolves it. An engineer can also help the
first execution slice by defining how that step maps to an action and what to report when the
mapping remains ambiguous.

## Linguists and research collaborators

We're looking for a methods review of a small English instruction set. Start with **12 original
sentence pairs** covering action versus assertion, referent ambiguity, and selection criteria such
as `latest`. Two reviewers label independently before seeing parser output. Record explicit
information, competing readings, the context needed to decide, and disagreements. The first
deliverable is a revised annotation guide and disagreement log. The pilot is too small to estimate
general accuracy.

Researchers can start by challenging a single pair or by reviewing how we sample cases and handle
abstentions.
[Universal Dependencies' contribution guide](https://universaldependencies.org/contributing/) and
[BLiMP's minimal pairs](https://github.com/alexwarstadt/blimp#data) are useful precedents for making
judgments inspectable. The task here is to separate linguistic interpretation from application
decisions.

## Compute and token sponsors

We're seeking credits for one offline comparison of the baseline parse with a normalization pass.
Use original or permission-cleared examples, freeze the inputs and scoring, and record a measured
baseline. A dry run sets the compute or token cap and the stopping point before a larger run. The
deliverable is a rerunnable report with cost, changed outcomes, regressions, and any null result.
Technical decisions and reporting stay with the project.

To discuss a pilot, contact [Fernando Camargo](https://github.com/fernandocamargo) with one sentence
pair, a review offer, or the kind of credit you could provide. Share only examples you have
permission to publish.
