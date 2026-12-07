import assert from "node:assert/strict";
import test from "node:test";

import { v1 } from "@aaw/prose-ast";
import type { Node } from "@aaw/prose-ast/v1/index";

void test("emits prose-ast/v1 Document -> Sentence stubs through the Markdown seam", () => {
  const content = [
    "# A0 fixture",
    "",
    "Open [Reports](./reports.md). Open `Experiments`.",
    "",
    "- Save it.",
    "",
    "| Step | Action |",
    "| --- | --- |",
    "| 1 | Select `Zone`. |",
  ].join("\n");
  const document = v1.fromMarkdownDocument({
    path: "a0.md",
    content,
  });

  assert.equal(document.schemaVersion, "prose-ast/v1");
  assert.equal(document.root.kind, "Document");
  assert.equal(document.root.provenance, "grammar");
  assert.equal(document.root.confidence, 1);
  assert.deepEqual(
    document.root.edges.map((item) => item.node.text),
    ["Open Reports.", "Open Experiments.", "Save it.", "1", "Select Zone."],
  );
  assert.equal(
    document.root.edges.every((item) => item.node.attrs["role"] === undefined),
    true,
  );
  assert.equal(
    markdownNodes(document.root).every((node) => node.attrs["role"] === undefined),
    true,
  );

  assertMarkdownMapped({
    content,
    node: sentenceByText(document.root, "Open Reports."),
    sourceEnclosure: "Open [Reports](./reports.md).",
  });
  assertMarkdownMapped({
    content,
    node: sentenceByText(document.root, "Open Experiments."),
    sourceEnclosure: "Open `Experiments`.",
  });
  assertMarkdownMapped({
    content,
    node: sentenceByText(document.root, "Select Zone."),
    sourceEnclosure: "Select `Zone`.",
  });
  assertSourceLiteral({
    content,
    node: sentenceByText(document.root, "Save it."),
  });
});

function sentenceByText(root: Node, text: string): Node {
  const node = root.edges.map((item) => item.node).find((item) => item.text === text);

  if (node === undefined) {
    assert.fail(`Expected v1 sentence "${text}".`);
  }

  return node;
}

function markdownNodes(root: Node): readonly { readonly attrs: Record<string, unknown> }[] {
  const nodes = root.attrs["markdownNodes"];

  return Array.isArray(nodes)
    ? nodes.flatMap((node) => {
        if (!isRecord(node) || !isRecord(node["attrs"])) {
          return [];
        }

        return [{ attrs: node["attrs"] }];
      })
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertMarkdownMapped(input: {
  readonly content: string;
  readonly node: Node;
  readonly sourceEnclosure: string;
}): void {
  const span = requireSpan(input.node);

  assert.equal(input.content.slice(span.start, span.end), input.sourceEnclosure);
  assert.notEqual(input.sourceEnclosure, input.node.text);
  assert.equal(input.node.sourceRanges?.length, input.node.text.length);
  assert.equal(renderedFromRanges(input.content, input.node.sourceRanges), input.node.text);
}

function assertSourceLiteral(input: { readonly content: string; readonly node: Node }): void {
  const span = requireSpan(input.node);

  assert.equal(input.node.sourceRanges, undefined);
  assert.equal(input.content.slice(span.start, span.end), input.node.text);
}

function requireSpan(node: Node): { readonly start: number; readonly end: number } {
  if (node.span === null) {
    assert.fail(`Expected ${node.kind} "${node.text}" to have a source span.`);
  }

  return node.span;
}

function renderedFromRanges(
  source: string,
  ranges: readonly { readonly start: number; readonly end: number }[] | undefined,
): string {
  if (ranges === undefined) {
    assert.fail("Expected sourceRanges.");
  }

  return ranges.map((range) => source.slice(range.start, range.end)).join("");
}
