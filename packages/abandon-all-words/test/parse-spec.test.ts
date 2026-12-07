import { parseSpec, parseSpecDocument } from "@everything-dies/abandon-all-words";
import assert from "node:assert/strict";
import { test } from "node:test";

const fixturePath = "packages/abandon-all-words/test/fixtures/parser-fixture.spec.md";

void test("parseSpec reads a Markdown spec into deterministic structure plus v1 statement ASTs", async () => {
  const parsed = await parseSpec(fixturePath);
  const reparsed = await parseSpec(fixturePath);

  assert.deepEqual(reparsed, parsed);
  assert.equal(parsed.schemaVersion, "parsed-spec/v0");
  assert.equal(parsed.source.path, fixturePath);
  assert.equal(parsed.structure.surface.schemaVersion, "surface/v0");
  assert.equal(parsed.structure.semanticTree.schemaVersion, "tree/v0");
  assert.equal(parsed.ast.schemaVersion, "prose-ast/v1");
  assert.deepEqual(
    parsed.statements.map((statement) => statement.text),
    ["Open Reports.", "Open Experiments.", "Save it.", "1", "Select Zone."],
  );
  assert.deepEqual(
    parsed.statements.map((statement) => statement.ast.kind),
    ["Sentence", "Sentence", "Sentence", "Sentence", "Sentence"],
  );
});

void test("parseSpec preserves source anchors and typed AST nodes per statement", async () => {
  const parsed = await parseSpec(fixturePath);
  const openReports = statementByText(parsed, "Open Reports.");
  const selectZone = statementByText(parsed, "Select Zone.");

  assert.equal(openReports.anchor.path, fixturePath);
  assert.equal(openReports.anchor.start.line, 5);
  assert.deepEqual(openReports.headingPath, ["Parser fixture", "Expected outcome"]);
  assert.equal(openReports.markdownKind, "statement");
  assert.equal(openReports.ast.text, "Open Reports.");
  assert.equal(openReports.ast.sourceRanges?.length, openReports.ast.text.length);
  assert.equal(selectZone.anchor.start.line, 11);
  assert.equal(selectZone.ast.attrs["table"] === undefined, false);
});

void test("parseSpecDocument is pure over explicit SourceDocument input", () => {
  const document = {
    content: ["# Inline doc", "", "Confirm it."].join("\n"),
    path: "inline.spec.md",
  };
  const parsed = parseSpecDocument(document);

  assert.deepEqual(parseSpecDocument(document), parsed);
  assert.equal(parsed.statements[0]?.anchor.path, "inline.spec.md");
  assert.equal(parsed.statements[0]?.anchor.start.line, 3);
  assert.equal(parsed.diagnostics.length, 0);
});

function statementByText(
  parsed: Awaited<ReturnType<typeof parseSpec>>,
  text: string,
): Awaited<ReturnType<typeof parseSpec>>["statements"][number] {
  const statement = parsed.statements.find((item) => item.text === text);

  if (statement === undefined) {
    assert.fail(`Expected statement "${text}".`);
  }

  return statement;
}
