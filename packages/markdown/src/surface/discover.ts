import { promises as fs } from "node:fs";
import path from "node:path";
import { sortBy } from "ramda";

import type { SourceDocument } from "./types.js";

export type ReadInput =
  | readonly string[]
  | {
      readonly paths: readonly string[];
      readonly prefix?: string;
      readonly root?: string;
    };

type ReadOptions = {
  readonly paths: readonly string[];
  readonly prefix?: string;
  readonly root?: string;
};

type WalkInput = {
  readonly directory: string;
  readonly extensions: readonly string[];
};

export async function discover(root: string): Promise<readonly string[]> {
  return walk({ directory: path.resolve(root), extensions: [".md"] });
}

export async function read(input: ReadInput): Promise<readonly SourceDocument[]> {
  const options = readOptions(input);

  return Promise.all(
    options.paths.map(async (filePath) => ({
      path: sourcePath({ filePath, options }),
      content: await fs.readFile(filePath, "utf8"),
    })),
  );
}

function readOptions(input: ReadInput): ReadOptions {
  return "paths" in input ? input : { paths: input };
}

function sourcePath(input: { readonly filePath: string; readonly options: ReadOptions }): string {
  if (input.options.root === undefined) {
    return input.filePath;
  }

  const root = path.resolve(input.options.root);
  const prefix = input.options.prefix ?? path.basename(root);
  const relative = path.relative(root, input.filePath);

  return toPosix(path.join(prefix, relative));
}

function toPosix(filePath: string): string {
  return filePath.split(path.sep).join(path.posix.sep);
}

async function walk(input: WalkInput): Promise<readonly string[]> {
  const entries = await fs.readdir(input.directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory() && (entry.name === "node_modules" || entry.name === ".git")) {
        return [];
      }

      const entryPath = path.join(input.directory, entry.name);

      if (entry.isDirectory()) {
        return walk({ ...input, directory: entryPath });
      }

      if (entry.isFile() && input.extensions.some((extension) => entry.name.endsWith(extension))) {
        return [entryPath];
      }

      return [];
    }),
  );

  return sortBy((filePath) => filePath, nested.flat());
}
