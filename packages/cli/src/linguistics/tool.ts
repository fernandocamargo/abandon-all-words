import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { RawCorefToolOptions } from "./coref-process.js";
import type { RawLinguisticsToolOptions } from "./types.js";

export function defaultRawLinguisticsTool(metaUrl: string): RawLinguisticsToolOptions {
  return defaultPythonTool({
    metaUrl,
    script: "worker.py",
  });
}

export function defaultRawCorefTool(metaUrl: string): RawCorefToolOptions {
  return defaultPythonTool({
    metaUrl,
    script: "coref_worker.py",
  });
}

function defaultPythonTool(input: {
  readonly metaUrl: string;
  readonly script: string;
}): RawLinguisticsToolOptions {
  const here = dirname(fileURLToPath(input.metaUrl));
  const candidates = [
    join(here, "..", "..", "tools", "linguistics", input.script),
    join(here, "..", "..", "..", "tools", "linguistics", input.script),
  ];
  const fallback = join(here, "..", "..", "tools", "linguistics", input.script);

  return {
    args: [candidates.find((candidate) => existsSync(candidate)) ?? fallback],
    command: "python3",
  };
}
