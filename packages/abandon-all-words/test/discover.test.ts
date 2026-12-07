import { discover, type TermNode } from "@everything-dies/abandon-all-words";
import assert from "node:assert/strict";
import { test } from "node:test";

const fixtureRoot = "packages/abandon-all-words/test/fixtures/discovery/project";

void test("discovers specs and glossary term tree in stable order", () => {
  const tree = discover(fixtureRoot);
  const repeated = discover(fixtureRoot);

  assert.deepEqual(repeated, tree);
  assert.equal(tree.schemaVersion, "discovered-tree/v0");
  assert.deepEqual(
    tree.specs.map((spec) => spec.path),
    ["specs/a.spec.md", "specs/b.spec.md"],
  );
  assert.deepEqual(
    tree.glossary.map((term) => term.path),
    ["glossary/pricing", "glossary/workflow"],
  );
  assert.deepEqual(
    requireTerm(tree.glossary, "glossary/pricing").children.map((term) => term.path),
    ["glossary/pricing/components"],
  );
  assert.deepEqual(
    requireTerm(tree.glossary, "glossary/pricing/components").children.map((term) => term.path),
    ["glossary/pricing/components/discount", "glossary/pricing/components/shipping-charge"],
  );
});

void test("resolves term ancestry and flat or foldered concern entries as paths", () => {
  const tree = discover(fixtureRoot);
  const shippingCharge = requireTerm(tree.glossary, "glossary/pricing/components/shipping-charge");
  const discount = requireTerm(tree.glossary, "glossary/pricing/components/discount");
  const pricing = requireTerm(tree.glossary, "glossary/pricing");

  assert.deepEqual(shippingCharge.ancestry, [
    { name: "pricing", path: "glossary/pricing" },
    { name: "components", path: "glossary/pricing/components" },
    { name: "shipping-charge", path: "glossary/pricing/components/shipping-charge" },
  ]);
  assert.deepEqual(shippingCharge.entries, {
    context: "glossary/pricing/components/shipping-charge/contexts/index.ts",
    handler: "glossary/pricing/components/shipping-charge/handlers/index.ts",
    indexMd: "glossary/pricing/components/shipping-charge/index.md",
  });
  assert.deepEqual(discount.entries, {
    context: "glossary/pricing/components/discount/context.ts",
    handler: undefined,
    indexMd: "glossary/pricing/components/discount/index.md",
  });
  assert.deepEqual(pricing.entries, {
    context: undefined,
    handler: "glossary/pricing/handler.ts",
    indexMd: "glossary/pricing/index.md",
  });
});

void test("keeps discovery inside the invocation root boundary", () => {
  const tree = discover(fixtureRoot, {
    glossary: ["glossary/**", "../outside-glossary/**"],
    specs: ["**/*.spec.md", "../outside.spec.md"],
  });

  assert.deepEqual(
    tree.specs.map((spec) => spec.path),
    ["specs/a.spec.md", "specs/b.spec.md"],
  );
  assert.equal(
    [
      ...tree.specs.map((spec) => spec.path),
      ...termDescendants(tree.glossary).map((term) => term.path),
    ].some((path) => path.includes("outside")),
    false,
  );
});

void test("supports parameterized globs without locking a config surface", () => {
  const tree = discover(fixtureRoot, {
    glossary: ["vocabulary/**"],
    specs: ["scenarios/**/*.md"],
  });

  assert.deepEqual(
    tree.specs.map((spec) => spec.path),
    ["scenarios/custom.md"],
  );
  assert.deepEqual(
    tree.glossary.map((term) => term.path),
    ["vocabulary/custom-term"],
  );
});

function requireTerm(terms: readonly TermNode[], path: string): TermNode {
  const term = termDescendants(terms).find((item) => item.path === path);

  if (term === undefined) {
    assert.fail(`Expected term "${path}".`);
  }

  return term;
}

function termDescendants(terms: readonly TermNode[]): readonly TermNode[] {
  return terms.flatMap((term) => [term, ...termDescendants(term.children)]);
}
