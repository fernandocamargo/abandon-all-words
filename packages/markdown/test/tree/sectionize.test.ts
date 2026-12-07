import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { tree, type SemanticNode, type SemanticTree } from "@aaw/markdown";

void test("sectionizes a journey spec into explicit section containment", async () => {
  const artifact = await sectionized("packages/markdown/test/fixtures/store/cancel-order.spec.md");
  const root = requireNode(artifact.root.children[0], "Expected a document section.");
  const visibleWorkflow = section({ root, text: "Visible workflow" });
  const visibleChildren = visibleWorkflow.children.map((child) => child.kind);
  const table = requireNode(
    visibleWorkflow.children.find((child) => child.kind === "table"),
    "Expected visible workflow table.",
  );
  const headerRow = requireNode(table.children[0], "Expected table header row.");
  const cancellationReasonRow = requireNode(
    table.children.find((row) => row.children[0]?.text === "Cancellation reason"),
    "Expected cancellation reason row.",
  );

  assert.equal(artifact.schemaVersion, "tree/v0");
  assert.equal(
    descendants(artifact.root).every((node) => tree.structuralKinds.includes(node.kind)),
    true,
  );
  assert.equal(root.kind, "section");
  assert.equal(root.text, "Cancel an order before shipment");
  assert.deepEqual(
    childSections(root).map((child) => child.text),
    ["Starting point", "Business intent", "Visible workflow", "Expected outcome"],
  );
  assert.deepEqual(visibleChildren, ["statementList", "table", "statementList"]);
  assert.equal(visibleWorkflow.role, "visible-workflow");
  assert.deepEqual(table.meta?.["columns"], ["Field or option", "Value"]);
  assert.equal(table.role, "visible-workflow");
  assert.equal(headerRow.meta?.["header"], true);
  assert.deepEqual(
    headerRow.children.map((cell) => cell.meta?.["header"]),
    [true, true],
  );
  assert.deepEqual(
    cancellationReasonRow.children.map((cell) => cell.text),
    ["Cancellation reason", '"Changed my mind"'],
  );
  assert.deepEqual(
    cancellationReasonRow.children.map((cell) => cell.meta?.["column"]),
    ["Field or option", "Value"],
  );
});

void test("sectionizes a matrix spec without flattening table row scope", async () => {
  const artifact = await sectionized(
    "packages/markdown/test/fixtures/store/refund-payment.spec.md",
  );
  const root = requireNode(artifact.root.children[0], "Expected a document section.");
  const businessRule = section({ root, text: "Business rule" });
  const resolutionMatrix = section({ root, text: "Resolution matrix" });
  const businessRuleStatements = requireNode(
    businessRule.children[0],
    "Expected Business rule statement list.",
  );
  const table = requireNode(
    resolutionMatrix.children.find((child) => child.kind === "table"),
    "Expected Resolution matrix table.",
  );
  const noPayment = requireNode(
    table.children.find((row) => row.children[0]?.text === "No payment yet"),
    "Expected authorization-only row.",
  );

  assert.equal(businessRule.role, "business-rule");
  assert.equal(businessRuleStatements.children.length, 5);
  assert.equal(
    businessRuleStatements.children[2]?.text,
    "A pending authorization is different from a captured payment.",
  );
  assert.equal(resolutionMatrix.role, "resolution");
  assert.deepEqual(table.meta?.["columns"], [
    "Case",
    "Order status",
    "Payment status",
    "Customer action",
    "Expected outcome",
  ]);
  assert.equal(table.children.length, 4);
  assert.deepEqual(
    noPayment.children.map((cell) => cell.text),
    ["No payment yet", "Packed", "Authorized", "Cancel order", "Release the authorization"],
  );
});

void test("preserves inline markdown links as structural source facts", () => {
  const artifact = tree.sectionize({
    document: {
      path: "inline-link.spec.md",
      content: [
        "# Linked glossary",
        "",
        "## Expected outcome",
        "",
        "Open [Order History](./order-history.md). Save it.",
      ].join("\n"),
    },
  });
  const expectedOutcome = section({
    root: requireNode(artifact.root.children[0], "Expected root section."),
    text: "Expected outcome",
  });
  const statementList = requireNode(
    expectedOutcome.children[0],
    "Expected paragraph statement list.",
  );
  const firstStatement = requireNode(statementList.children[0], "Expected first sentence.");
  const secondStatement = requireNode(statementList.children[1], "Expected second sentence.");
  const link = requireNode(firstStatement.children[0], "Expected link child.");

  assert.equal(statementList.children.length, 2);
  assert.equal(firstStatement.text, "Open Order History.");
  assert.equal(firstStatement.role, "expected-outcome");
  assert.equal(secondStatement.text, "Save it.");
  assert.equal(secondStatement.children.length, 0);
  assert.equal(offset(firstStatement, "end") < offset(secondStatement, "start"), true);
  assert.equal(link.kind, "link");
  assert.equal(link.text, "Order History");
  assert.equal(link.meta?.["url"], "./order-history.md");
  assert.equal(link.anchor.start.line, 5);
});

void test("assigns repeated paragraph links to their source sentence only", () => {
  const artifact = tree.sectionize({
    document: {
      path: "repeated-links.spec.md",
      content: [
        "# Repeated links",
        "",
        "## Expected outcome",
        "",
        "Read [Guide](./first.md). Then read [Guide](./second.md).",
      ].join("\n"),
    },
  });
  const expectedOutcome = section({
    root: requireNode(artifact.root.children[0], "Expected root section."),
    text: "Expected outcome",
  });
  const statementList = requireNode(
    expectedOutcome.children[0],
    "Expected paragraph statement list.",
  );
  const firstStatement = requireNode(statementList.children[0], "Expected first sentence.");
  const secondStatement = requireNode(statementList.children[1], "Expected second sentence.");
  const ids = descendants(artifact.root).map((node) => node.id);

  assert.equal(statementList.children.length, 2);
  assert.equal(firstStatement.text, "Read Guide.");
  assert.equal(secondStatement.text, "Then read Guide.");
  assert.deepEqual(linkUrls(firstStatement), ["./first.md"]);
  assert.deepEqual(linkUrls(secondStatement), ["./second.md"]);
  assert.equal(new Set(ids).size, ids.length);
});

void test("assigns paragraph links by source position instead of rendered text offset", () => {
  const artifact = tree.sectionize({
    document: {
      path: "same-line-links.spec.md",
      content: [
        "# Same line links",
        "",
        "## Expected outcome",
        "",
        "Compare [Shipping Charge](./first.md) with [Shipping Charge](./second.md). Confirm [Shipping Charge](./third.md).",
      ].join("\n"),
    },
  });
  const expectedOutcome = section({
    root: requireNode(artifact.root.children[0], "Expected root section."),
    text: "Expected outcome",
  });
  const statementList = requireNode(
    expectedOutcome.children[0],
    "Expected paragraph statement list.",
  );
  const firstStatement = requireNode(statementList.children[0], "Expected first sentence.");
  const secondStatement = requireNode(statementList.children[1], "Expected second sentence.");
  const ids = descendants(artifact.root).map((node) => node.id);

  assert.equal(statementList.children.length, 2);
  assert.equal(firstStatement.text, "Compare Shipping Charge with Shipping Charge.");
  assert.equal(secondStatement.text, "Confirm Shipping Charge.");
  assert.deepEqual(linkUrls(firstStatement), ["./first.md", "./second.md"]);
  assert.deepEqual(linkUrls(secondStatement), ["./third.md"]);
  assert.equal(new Set(ids).size, ids.length);
});

void test("keeps a paragraph link when the sentence starts with that link", () => {
  const artifact = tree.sectionize({
    document: {
      path: "sentence-initial-link.spec.md",
      content: [
        "# Sentence initial link",
        "",
        "## Expected outcome",
        "",
        "[Shipping Charge](./shipping-charge.md) is charged at checkout. Confirm it.",
      ].join("\n"),
    },
  });
  const expectedOutcome = section({
    root: requireNode(artifact.root.children[0], "Expected root section."),
    text: "Expected outcome",
  });
  const statementList = requireNode(
    expectedOutcome.children[0],
    "Expected paragraph statement list.",
  );
  const firstStatement = requireNode(statementList.children[0], "Expected first sentence.");
  const secondStatement = requireNode(statementList.children[1], "Expected second sentence.");
  const link = requireNode(firstStatement.children[0], "Expected sentence-initial link.");

  assert.equal(statementList.children.length, 2);
  assert.equal(firstStatement.text, "Shipping Charge is charged at checkout.");
  assert.equal(secondStatement.text, "Confirm it.");
  assert.deepEqual(linkUrls(firstStatement), ["./shipping-charge.md"]);
  assert.deepEqual(linkUrls(secondStatement), []);
  assert.equal(link.anchor.start.column, 1);
});

void test("maps inline code rendered text to the fenced source token content", () => {
  const content = [
    "# Inline code",
    "",
    "## Expected outcome",
    "",
    "Open `Experiments`. Then open [Experiments](/experiments).",
  ].join("\n");
  const artifact = tree.sectionize({
    document: {
      path: "inline-code.spec.md",
      content,
    },
  });
  const expectedOutcome = section({
    root: requireNode(artifact.root.children[0], "Expected root section."),
    text: "Expected outcome",
  });
  const statementList = requireNode(
    expectedOutcome.children[0],
    "Expected paragraph statement list.",
  );
  const codeStatement = requireNode(statementList.children[0], "Expected inline-code sentence.");
  const linkStatement = requireNode(statementList.children[1], "Expected inline-link sentence.");

  assert.equal(codeStatement.text, "Open Experiments.");
  assert.equal(linkStatement.text, "Then open Experiments.");
  assert.equal(
    sourceForRenderedSpan({ content, node: codeStatement, text: "Experiments" }),
    "Experiments",
  );
  assert.equal(
    sourceForRenderedSpan({ content, node: linkStatement, text: "Experiments" }),
    "Experiments",
  );
});

void test("captures full GFM block kinds and inline mark spans", () => {
  const artifact = tree.sectionize({
    document: {
      path: "gfm.spec.md",
      content: [
        "# GFM",
        "",
        "> Quote with **strong** and [Guide][guide].",
        "",
        "- [x] Done with *emphasis* and `FEATURE_ALPHA`",
        "- [ ] Pending ~~strike~~",
        "",
        "```ts",
        "const value = 1",
        "```",
        "",
        "---",
        "",
        "<div>html</div>",
        "",
        "See ![Diagram](./diagram.png) and ![Logo][logo] with footnote[^note].\\",
        "Next line.",
        "",
        '[guide]: ./guide.md "Guide"',
        "[logo]: ./logo.png",
        "[^note]: Footnote *body*.",
      ].join("\n"),
    },
  });
  const nodes = descendants(artifact.root);
  const kinds = nodes.map((node) => node.kind);
  const listItems = nodes.filter((node) => node.meta?.["source"] === "listItem");
  const markedStatements = nodes.filter((node) => Array.isArray(node.meta?.["inlineMarks"]));
  const marks = markedStatements.flatMap((node) =>
    arrayValue(node.meta?.["inlineMarks"], "inlineMarks"),
  );

  assert.equal(kinds.includes("blockquote"), true);
  assert.equal(kinds.includes("codeBlock"), true);
  assert.equal(kinds.includes("thematicBreak"), true);
  assert.equal(kinds.includes("htmlBlock"), true);
  assert.equal(kinds.includes("footnoteDefinition"), true);
  assert.equal(kinds.includes("linkDefinition"), true);
  assert.deepEqual(
    listItems.map((node) => node.meta?.["checked"]),
    [true, false],
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "Strong"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "Emphasis"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "InlineCode"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "Strikethrough"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "Image"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "ImageReference"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "FootnoteReference"),
    true,
  );
  assert.equal(
    marks.some((mark) => recordValue(mark, "mark")["kind"] === "LineBreak"),
    true,
  );
});

async function sectionized(path: string): Promise<SemanticTree> {
  const content = await readFile(path, "utf8");

  return tree.sectionize({
    document: {
      path,
      content,
    },
  });
}

function section(input: { readonly root: SemanticNode; readonly text: string }): SemanticNode {
  return requireNode(
    descendants(input.root).find((node) => node.kind === "section" && node.text === input.text),
    `Expected section "${input.text}".`,
  );
}

function childSections(node: SemanticNode): readonly SemanticNode[] {
  return node.children.filter((child) => child.kind === "section");
}

function linkUrls(node: SemanticNode): readonly unknown[] {
  return node.children.filter((child) => child.kind === "link").map((child) => child.meta?.["url"]);
}

function arrayValue(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    assert.fail(`Expected ${label}.`);
  }

  return value;
}

function recordValue(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    assert.fail(`Expected ${label}.`);
  }

  return value as Record<string, unknown>;
}

function sourceForRenderedSpan(input: {
  readonly content: string;
  readonly node: SemanticNode;
  readonly text: string;
}): string {
  const start = input.node.text.indexOf(input.text);

  if (start === -1) {
    assert.fail(`Expected "${input.node.text}" to include "${input.text}".`);
  }

  const points = input.node.textMap?.slice(start, start + input.text.length);
  const first = points?.[0]?.offset;
  const last = points?.at(-1)?.offset;

  if (first === undefined || last === undefined) {
    assert.fail(`Expected "${input.node.id}" textMap to include offsets for "${input.text}".`);
  }

  return input.content.slice(first, last + 1);
}

function descendants(node: SemanticNode): readonly SemanticNode[] {
  return [node, ...node.children.flatMap(descendants)];
}

function offset(node: SemanticNode, side: "start" | "end"): number {
  const value = node.anchor[side].offset;

  if (value === undefined) {
    assert.fail(`Expected ${node.id} ${side} anchor to include an offset.`);
  }

  return value;
}

function requireNode(node: SemanticNode | undefined, message: string): SemanticNode {
  if (node === undefined) {
    assert.fail(message);
  }

  return node;
}
