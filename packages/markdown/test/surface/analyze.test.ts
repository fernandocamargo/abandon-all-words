import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { surface } from "@aaw/markdown";

void test("analyzes sectioned product rules and decision tables with source anchors", async () => {
  const path = "packages/markdown/test/fixtures/store/refund-payment.spec.md";
  const content = await readFile(path, "utf8");
  const artifact = surface.parse({ path, content });

  assert.equal(artifact.schemaVersion, "surface/v0");
  assert.equal(artifact.source.path, path);
  assert.equal(artifact.blocks[0]?.kind, "heading");
  assert.equal(artifact.blocks[0]?.anchor.start.line, 1);

  const listItems = artifact.blocks.filter((block) => block.kind === "listItem");
  assert.equal(listItems[0]?.text, "A customer can cancel a packed order before shipment.");
  assert.deepEqual(listItems[0]?.headingPath, [
    "Choose the refund for a cancelled order",
    "Business rule",
  ]);

  const table = artifact.blocks.find((block) => block.kind === "table");
  if (!table) {
    assert.fail("Expected a table block in the surface artifact.");
  }

  assert.deepEqual(
    table.header.map((cell) => cell.text),
    ["Case", "Order status", "Payment status", "Customer action", "Expected outcome"],
  );
  assert.equal(table.rows.length, 3);
  assert.deepEqual(
    table.rows[2]?.cells.map((cell) => cell.text),
    ["No payment yet", "Packed", "Authorized", "Cancel order", "Release the authorization"],
  );
  assert.deepEqual(table.headingPath, [
    "Choose the refund for a cancelled order",
    "Resolution matrix",
  ]);
});
