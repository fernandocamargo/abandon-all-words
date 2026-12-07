export const cascadeSchemaVersion = "cascade/v0" as const;

export type CascadeSchemaVersion = typeof cascadeSchemaVersion;

export type CascadeContext = Readonly<Record<string, unknown>>;

export type CascadeLayer = {
  readonly path: string;
  readonly name?: string | undefined;
  readonly handlers?: readonly unknown[] | undefined;
  readonly context?: CascadeContext | undefined;
};

export type CascadeOverride = {
  readonly index?: number | undefined;
  readonly key?: string | undefined;
  readonly path?: string | undefined;
  readonly sourcePath: string;
  readonly value: unknown;
};

export type HandlerExplain = {
  readonly index: number;
  readonly key?: string | undefined;
  readonly overrides: readonly CascadeOverride[];
  readonly sourcePath: string;
  readonly value: unknown;
};

export type ContextExplain = {
  readonly keyPath: readonly string[];
  readonly overrides: readonly CascadeOverride[];
  readonly path: string;
  readonly sourcePath: string;
  readonly value: unknown;
};

export type CascadeExplain = {
  readonly context: readonly ContextExplain[];
  readonly handlers: readonly HandlerExplain[];
};

export type EffectiveConfig = {
  readonly schemaVersion: CascadeSchemaVersion;
  readonly context: CascadeContext;
  readonly explain: CascadeExplain;
  readonly handlers: readonly unknown[];
};

export type CascadeConcernResult<Value, Explain> = {
  readonly value: Value;
  readonly explain: Explain;
};

export type CascadeConcernStrategy<Value, Explain> = {
  readonly compile: (ancestry: readonly CascadeLayer[]) => CascadeConcernResult<Value, Explain>;
};

export type CascadeStrategies = {
  readonly context: CascadeConcernStrategy<CascadeContext, readonly ContextExplain[]>;
  readonly handlers: CascadeConcernStrategy<readonly unknown[], readonly HandlerExplain[]>;
};

export type HandlerKey = (handler: unknown) => string | undefined;

export type CompileCascadeOptions = {
  readonly handlerKey?: HandlerKey | undefined;
  readonly strategies?: Partial<CascadeStrategies> | undefined;
};

type HandlerOrigin = {
  readonly handlerIndex: number;
  readonly key?: string | undefined;
  readonly layerIndex: number;
  readonly sourcePath: string;
  readonly value: unknown;
};

type ContextOrigin = {
  readonly key: string;
  readonly keyPath: readonly string[];
  readonly layerIndex: number;
  readonly sourcePath: string;
  readonly value: unknown;
};

export function compileCascade(
  ancestry: readonly CascadeLayer[],
  options: CompileCascadeOptions = {},
): EffectiveConfig {
  const defaults = defaultCascadeStrategies(
    options.handlerKey === undefined ? {} : { handlerKey: options.handlerKey },
  );
  const strategies = {
    context: options.strategies?.context ?? defaults.context,
    handlers: options.strategies?.handlers ?? defaults.handlers,
  } satisfies CascadeStrategies;
  const handlers = strategies.handlers.compile(ancestry);
  const context = strategies.context.compile(ancestry);

  return {
    context: context.value,
    explain: {
      context: context.explain,
      handlers: handlers.explain,
    },
    handlers: handlers.value,
    schemaVersion: cascadeSchemaVersion,
  };
}

export function defaultCascadeStrategies(
  input: {
    readonly handlerKey?: HandlerKey | undefined;
  } = {},
): CascadeStrategies {
  return {
    context: contextStrategy,
    handlers: handlersStrategy(input.handlerKey),
  };
}

function handlersStrategy(
  handlerKey: HandlerKey | undefined,
): CascadeConcernStrategy<readonly unknown[], readonly HandlerExplain[]> {
  return {
    compile: (ancestry) => {
      const origins = ancestry
        .map((layer, layerIndex) =>
          (layer.handlers ?? []).map((value, handlerIndex) =>
            handlerOrigin({ handlerIndex, handlerKey, layer, layerIndex, value }),
          ),
        )
        .reduceRight<
          readonly HandlerOrigin[]
        >((handlers, layerHandlers) => [...handlers, ...layerHandlers], []);

      return {
        explain: origins.map((origin, index) => ({
          index,
          ...(origin.key === undefined ? {} : { key: origin.key }),
          overrides: handlerOverrides({ index, origin, origins }),
          sourcePath: origin.sourcePath,
          value: origin.value,
        })),
        value: origins.map((origin) => origin.value),
      };
    },
  };
}

function handlerOrigin(input: {
  readonly handlerIndex: number;
  readonly handlerKey: HandlerKey | undefined;
  readonly layer: CascadeLayer;
  readonly layerIndex: number;
  readonly value: unknown;
}): HandlerOrigin {
  const key = input.handlerKey?.(input.value);

  return {
    handlerIndex: input.handlerIndex,
    layerIndex: input.layerIndex,
    sourcePath: input.layer.path,
    value: input.value,
    ...(key === undefined ? {} : { key }),
  };
}

function handlerOverrides(input: {
  readonly index: number;
  readonly origin: HandlerOrigin;
  readonly origins: readonly HandlerOrigin[];
}): readonly CascadeOverride[] {
  return input.origin.key === undefined
    ? []
    : input.origins.slice(input.index + 1).flatMap((candidate, offset) =>
        candidate.key === input.origin.key
          ? [
              {
                index: input.index + 1 + offset,
                key: candidate.key,
                sourcePath: candidate.sourcePath,
                value: candidate.value,
              },
            ]
          : [],
      );
}

const contextStrategy: CascadeConcernStrategy<CascadeContext, readonly ContextExplain[]> = {
  compile: (ancestry) => {
    const context = ancestry.reduce<CascadeContext>(
      (merged, layer) =>
        layer.context === undefined ? merged : deepMergeContext(merged, layer.context),
      {},
    );
    const origins = ancestry.flatMap((layer, layerIndex) =>
      layer.context === undefined
        ? []
        : contextOrigins({
            context: layer.context,
            layerIndex,
            sourcePath: layer.path,
          }),
    );

    return {
      explain: contextOrigins({ context, layerIndex: -1, sourcePath: "" }).flatMap((entry) =>
        contextExplain({ entry, origins }),
      ),
      value: context,
    };
  },
};

function contextExplain(input: {
  readonly entry: ContextOrigin;
  readonly origins: readonly ContextOrigin[];
}): readonly ContextExplain[] {
  const candidates = input.origins.filter((origin) => origin.key === input.entry.key);
  const winner = candidates.at(-1);

  return winner === undefined
    ? []
    : [
        {
          keyPath: input.entry.keyPath,
          overrides: candidates.slice(0, -1).map((candidate) => ({
            path: candidate.key,
            sourcePath: candidate.sourcePath,
            value: candidate.value,
          })),
          path: input.entry.key,
          sourcePath: winner.sourcePath,
          value: input.entry.value,
        },
      ];
}

function contextOrigins(input: {
  readonly context: CascadeContext;
  readonly layerIndex: number;
  readonly sourcePath: string;
  readonly path?: readonly string[] | undefined;
}): readonly ContextOrigin[] {
  const path = input.path ?? [];

  return Object.keys(input.context)
    .sort(compareStable)
    .flatMap((key) => {
      const value = input.context[key];
      const keyPath = [...path, key];

      return isContextRecord(value)
        ? contextOrigins({
            context: value,
            layerIndex: input.layerIndex,
            path: keyPath,
            sourcePath: input.sourcePath,
          })
        : [
            {
              key: keyPath.join("."),
              keyPath,
              layerIndex: input.layerIndex,
              sourcePath: input.sourcePath,
              value,
            },
          ];
    });
}

function deepMergeContext(base: CascadeContext, overlay: CascadeContext): CascadeContext {
  return Object.fromEntries(
    uniqueSorted([...Object.keys(base), ...Object.keys(overlay)]).map((key) => [
      key,
      mergedValue({ base, key, overlay }),
    ]),
  );
}

function mergedValue(input: {
  readonly base: CascadeContext;
  readonly key: string;
  readonly overlay: CascadeContext;
}): unknown {
  const baseHasKey = Object.hasOwn(input.base, input.key);
  const overlayHasKey = Object.hasOwn(input.overlay, input.key);
  const baseValue = input.base[input.key];
  const overlayValue = input.overlay[input.key];

  if (!overlayHasKey) {
    return baseValue;
  }

  if (!baseHasKey) {
    return overlayValue;
  }

  return isContextRecord(baseValue) && isContextRecord(overlayValue)
    ? deepMergeContext(baseValue, overlayValue)
    : overlayValue;
}

function isContextRecord(value: unknown): value is CascadeContext {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort(compareStable);
}

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
