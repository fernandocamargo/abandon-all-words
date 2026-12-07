import {
  compileCascade,
  type CascadeContext,
  type CascadeLayer,
  type ContextExplain,
} from "@everything-dies/abandon-all-words";
import assert from "node:assert/strict";
import { test } from "node:test";

const routeKey = (handler: unknown): string | undefined =>
  isRecord(handler) && typeof handler["route"] === "string" ? handler["route"] : undefined;

void test("concatenates handlers leaf-first so nearest routes shadow ancestors", () => {
  const rootRoute = { route: "GET /pricing", source: "root" };
  const leafRoute = { route: "GET /pricing", source: "leaf" };
  const rootFallback = { route: "GET /fallback", source: "root" };
  const result = compileCascade(
    [
      { handlers: [rootRoute, rootFallback], path: "glossary/pricing" },
      { handlers: [leafRoute], path: "glossary/pricing/components/shipping-charge" },
    ],
    { handlerKey: routeKey },
  );

  assert.deepEqual(result.handlers, [leafRoute, rootRoute, rootFallback]);
  assert.notDeepEqual(result.handlers, [rootRoute, rootFallback, leafRoute]);
  assert.deepEqual(result.explain.handlers[0], {
    index: 0,
    key: "GET /pricing",
    overrides: [
      {
        index: 1,
        key: "GET /pricing",
        sourcePath: "glossary/pricing",
        value: rootRoute,
      },
    ],
    sourcePath: "glossary/pricing/components/shipping-charge",
    value: leafRoute,
  });
});

void test("deep-merges context nearest-wins and explains the winning origin", () => {
  const result = compileCascade([
    {
      context: {
        network: {
          retries: 1,
          timeoutMs: 5000,
        },
        persona: "anonymous",
      },
      path: "glossary/pricing",
    },
    {
      context: {
        network: {
          timeoutMs: 1000,
        },
      },
      path: "glossary/pricing/components",
    },
    {
      context: {
        network: {
          endpoint: "/shipping-charge",
        },
        persona: "merchant",
      },
      path: "glossary/pricing/components/shipping-charge",
    },
  ]);

  assert.deepEqual(result.context, {
    network: {
      endpoint: "/shipping-charge",
      retries: 1,
      timeoutMs: 1000,
    },
    persona: "merchant",
  });
  assert.deepEqual(contextTrace(result.explain.context, "network.timeoutMs"), {
    keyPath: ["network", "timeoutMs"],
    overrides: [
      {
        path: "network.timeoutMs",
        sourcePath: "glossary/pricing",
        value: 5000,
      },
    ],
    path: "network.timeoutMs",
    sourcePath: "glossary/pricing/components",
    value: 1000,
  });
  assert.equal(
    contextTrace(result.explain.context, "persona").sourcePath,
    "glossary/pricing/components/shipping-charge",
  );
  assert.equal(
    contextTrace(result.explain.context, "network.retries").sourcePath,
    "glossary/pricing",
  );
});

void test("keeps the fold pure and supports per-concern strategy replacement", () => {
  const ancestry: readonly CascadeLayer[] = [
    { context: { root: true }, handlers: ["root"], path: "glossary/root" },
    { context: { leaf: true }, handlers: ["leaf"], path: "glossary/root/leaf" },
  ];
  const before = JSON.stringify(ancestry);
  const result = compileCascade(ancestry, {
    strategies: {
      handlers: {
        compile: () => ({
          explain: [
            {
              index: 0,
              overrides: [],
              sourcePath: "custom-strategy",
              value: "custom",
            },
          ],
          value: ["custom"],
        }),
      },
    },
  });

  assert.equal(JSON.stringify(ancestry), before);
  assert.deepEqual(result.handlers, ["custom"]);
  assert.deepEqual(result.context, { leaf: true, root: true });
  assert.equal(result.explain.handlers[0]?.sourcePath, "custom-strategy");
});

void test("treats handlers as opaque when no key strategy is provided", () => {
  const result = compileCascade([
    { handlers: [{ route: "GET /pricing" }], path: "glossary/pricing" },
    { handlers: [{ route: "GET /pricing" }], path: "glossary/pricing/shipping-charge" },
  ]);

  assert.equal(result.handlers.length, 2);
  assert.deepEqual(
    result.explain.handlers.map((entry) => entry.overrides),
    [[], []],
  );
});

function contextTrace(entries: readonly ContextExplain[], path: string): ContextExplain {
  const entry = entries.find((item) => item.path === path);

  if (entry === undefined) {
    assert.fail(`Expected context trace for "${path}".`);
  }

  return entry;
}

function isRecord(value: unknown): value is CascadeContext {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
