import {
  compileCascade,
  discover,
  loadCascadeLayers,
  loadHandlers,
  loadModule,
  type TermNode,
} from "@everything-dies/abandon-all-words";
import assert from "node:assert/strict";
import { test } from "node:test";

const fixtureRoot = "packages/abandon-all-words/test/fixtures/loader/project";

void test("loads TypeScript handler modules through the runtime loader", async () => {
  const result = await loadModule(`${fixtureRoot}/glossary/pricing/handler.ts`, {
    sourcePath: "glossary/pricing/handler.ts",
  });

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.module?.["handlers"], [
    {
      route: "GET /pricing",
      source: "pricing",
    },
  ]);
});

void test("extracts opaque handler arrays without importing consumer handler types", async () => {
  const result = await loadHandlers(`${fixtureRoot}/glossary/pricing/handler.ts`, {
    sourcePath: "glossary/pricing/handler.ts",
  });

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.handlers, [
    {
      route: "GET /pricing",
      source: "pricing",
    },
  ]);
});

void test("turns missing modules and bad handler exports into diagnostics", async () => {
  const missing = await loadHandlers(`${fixtureRoot}/glossary/missing/handler.ts`, {
    sourcePath: "glossary/missing/handler.ts",
  });
  const badExport = await loadHandlers(`${fixtureRoot}/glossary/bad-export/handler.ts`, {
    sourcePath: "glossary/bad-export/handler.ts",
  });

  assert.deepEqual(missing.handlers, []);
  assert.equal(missing.diagnostics[0]?.code, "aaw.loader.import-failed");
  assert.equal(missing.diagnostics[0]?.sourcePath, "glossary/missing/handler.ts");
  assert.deepEqual(badExport.handlers, []);
  assert.deepEqual(badExport.diagnostics, [
    {
      code: "aaw.loader.handlers-not-array",
      message: 'Module "glossary/bad-export/handler.ts" must export a handlers array.',
      severity: "error",
      sourcePath: "glossary/bad-export/handler.ts",
    },
  ]);
});

void test("bridges a discovered term to cascade layers with loaded handlers", async () => {
  const tree = discover(fixtureRoot);
  const shippingCharge = requireTerm(tree.glossary, "glossary/pricing/components/shipping-charge");
  const result = await loadCascadeLayers({
    glossary: tree.glossary,
    root: fixtureRoot,
    term: shippingCharge,
  });
  const repeated = await loadCascadeLayers({
    glossary: tree.glossary,
    root: fixtureRoot,
    term: shippingCharge,
  });

  assert.deepEqual(result, repeated);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(
    result.layers.some((layer) => layer.context !== undefined),
    false,
  );
  assert.deepEqual(result.layers, [
    {
      handlers: [
        {
          route: "GET /pricing",
          source: "pricing",
        },
      ],
      name: "pricing",
      path: "glossary/pricing",
    },
    {
      name: "components",
      path: "glossary/pricing/components",
    },
    {
      handlers: [
        {
          route: "GET /shipping-charge",
          source: "shipping-charge",
        },
      ],
      name: "shipping-charge",
      path: "glossary/pricing/components/shipping-charge",
    },
  ]);
  assert.deepEqual(
    compileCascade(result.layers, { handlerKey }).handlers.map((handler) =>
      isHandler(handler) ? handler.source : "(unknown)",
    ),
    ["shipping-charge", "pricing"],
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

function handlerKey(handler: unknown): string | undefined {
  return isHandler(handler) ? handler.route : undefined;
}

function isHandler(handler: unknown): handler is {
  readonly route: string;
  readonly source: string;
} {
  return (
    isRecord(handler) &&
    typeof handler["route"] === "string" &&
    typeof handler["source"] === "string"
  );
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
