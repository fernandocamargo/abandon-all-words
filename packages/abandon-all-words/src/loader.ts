import { createJiti } from "jiti";
import { resolve } from "node:path";

import type { Diagnostic } from "@aaw/prose-ast/v1/index";

import type { CascadeLayer } from "./cascade.js";
import type { TermNode } from "./discover.js";

export type LoaderDiagnostic = Diagnostic & {
  readonly sourcePath: string;
};

export type LoadModuleResult = {
  readonly module: Readonly<Record<string, unknown>> | undefined;
  readonly diagnostics: readonly LoaderDiagnostic[];
};

export type LoadHandlersResult = {
  readonly handlers: readonly unknown[];
  readonly diagnostics: readonly LoaderDiagnostic[];
};

export type LoadCascadeLayersInput = {
  readonly root: string;
  readonly term: TermNode;
  readonly glossary: readonly TermNode[];
};

export type LoadCascadeLayersResult = {
  readonly layers: readonly CascadeLayer[];
  readonly diagnostics: readonly LoaderDiagnostic[];
};

type LoadPathOptions = {
  readonly sourcePath?: string | undefined;
};

type CascadeLayerEntry = {
  readonly layer: CascadeLayer;
  readonly diagnostics: readonly LoaderDiagnostic[];
};

const jiti = createJiti(import.meta.url, {
  fsCache: false,
  moduleCache: false,
});

export async function loadModule(
  path: string,
  options: LoadPathOptions = {},
): Promise<LoadModuleResult> {
  const sourcePath = options.sourcePath ?? path;

  try {
    const loaded = await jiti.import(resolve(path));

    return isRecord(loaded)
      ? { diagnostics: [], module: loaded }
      : {
          diagnostics: [
            diagnostic({
              code: "aaw.loader.module-not-record",
              message: `Module "${sourcePath}" did not export an object.`,
              sourcePath,
            }),
          ],
          module: undefined,
        };
  } catch (error) {
    return {
      diagnostics: [
        diagnostic({
          code: "aaw.loader.import-failed",
          message: `Could not import "${sourcePath}": ${errorMessage(error)}`,
          sourcePath,
        }),
      ],
      module: undefined,
    };
  }
}

export async function loadHandlers(
  path: string,
  options: LoadPathOptions = {},
): Promise<LoadHandlersResult> {
  const sourcePath = options.sourcePath ?? path;
  const loaded = await loadModule(path, { sourcePath });

  if (loaded.module === undefined) {
    return {
      diagnostics: loaded.diagnostics,
      handlers: [],
    };
  }

  const { handlers } = loaded.module;

  return Array.isArray(handlers)
    ? {
        diagnostics: loaded.diagnostics,
        handlers: [...handlers],
      }
    : {
        diagnostics: [
          ...loaded.diagnostics,
          diagnostic({
            code: "aaw.loader.handlers-not-array",
            message: `Module "${sourcePath}" must export a handlers array.`,
            sourcePath,
          }),
        ],
        handlers: [],
      };
}

export async function loadCascadeLayers(
  input: LoadCascadeLayersInput,
): Promise<LoadCascadeLayersResult> {
  const termByPath = new Map(termDescendants(input.glossary).map((term) => [term.path, term]));
  const entries = await Promise.all(
    input.term.ancestry.map((ancestor) =>
      cascadeLayerEntry({
        ancestor,
        root: input.root,
        term: termByPath.get(ancestor.path),
      }),
    ),
  );

  return {
    diagnostics: entries.flatMap((entry) => entry.diagnostics),
    layers: entries.map((entry) => entry.layer),
  };
}

async function cascadeLayerEntry(input: {
  readonly ancestor: TermNode["ancestry"][number];
  readonly root: string;
  readonly term: TermNode | undefined;
}): Promise<CascadeLayerEntry> {
  if (input.term === undefined) {
    return {
      diagnostics: [
        diagnostic({
          code: "aaw.loader.ancestor-not-found",
          message: `No discovered term exists for ancestor "${input.ancestor.path}".`,
          sourcePath: input.ancestor.path,
        }),
      ],
      layer: {
        name: input.ancestor.name,
        path: input.ancestor.path,
      },
    };
  }

  if (input.term.entries.handler === undefined) {
    return {
      diagnostics: [],
      layer: {
        name: input.ancestor.name,
        path: input.ancestor.path,
      },
    };
  }

  const loaded = await loadHandlers(resolve(input.root, input.term.entries.handler), {
    sourcePath: input.term.entries.handler,
  });

  return {
    diagnostics: loaded.diagnostics,
    layer: {
      handlers: loaded.handlers,
      name: input.ancestor.name,
      path: input.ancestor.path,
    },
  };
}

function termDescendants(terms: readonly TermNode[]): readonly TermNode[] {
  return terms.flatMap((term) => [term, ...termDescendants(term.children)]);
}

function diagnostic(input: {
  readonly code: string;
  readonly message: string;
  readonly sourcePath: string;
}): LoaderDiagnostic {
  return {
    code: input.code,
    message: input.message,
    severity: "error",
    sourcePath: input.sourcePath,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
