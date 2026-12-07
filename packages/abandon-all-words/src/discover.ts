import { basename, dirname, isAbsolute, posix, relative as relativePath, resolve } from "node:path";
import { globSync } from "tinyglobby";

export const discoveredTreeSchemaVersion = "discovered-tree/v0" as const;

export const defaultDiscoverGlobs = {
  glossary: ["glossary/**"],
  ignore: ["**/dist/**", "**/node_modules/**"],
  specs: ["**/*.spec.md"],
} as const;

export type DiscoveredTreeSchemaVersion = typeof discoveredTreeSchemaVersion;

export type DiscoverGlobs = {
  readonly glossary?: readonly string[] | undefined;
  readonly ignore?: readonly string[] | undefined;
  readonly specs?: readonly string[] | undefined;
};

export type ResolvedDiscoverGlobs = {
  readonly glossary: readonly string[];
  readonly ignore: readonly string[];
  readonly specs: readonly string[];
};

export type DiscoveredTree = {
  readonly schemaVersion: DiscoveredTreeSchemaVersion;
  readonly root: string;
  readonly globs: ResolvedDiscoverGlobs;
  readonly specs: readonly SpecFile[];
  readonly glossary: readonly TermNode[];
};

export type SpecFile = {
  readonly path: string;
  readonly name: string;
};

export type TermEntries = {
  readonly context?: string | undefined;
  readonly handler?: string | undefined;
  readonly indexMd?: string | undefined;
};

export type TermAncestor = {
  readonly path: string;
  readonly name: string;
};

export type TermNode = {
  readonly path: string;
  readonly name: string;
  readonly ancestry: readonly TermAncestor[];
  readonly entries: TermEntries;
  readonly children: readonly TermNode[];
};

type GlobInput = {
  readonly ignore: readonly string[];
  readonly patterns: readonly string[];
  readonly root: string;
};

const termIndexFile = "index.md";
const handlerEntryPaths = ["handler.ts", "handlers/index.ts"] as const;
const contextEntryPaths = ["context.ts", "contexts/index.ts"] as const;

export function discover(root: string, globs: DiscoverGlobs = {}): DiscoveredTree {
  const rootPath = resolve(root);
  const resolvedGlobs = withDefaultGlobs(globs);
  const specPaths = globFiles({
    ignore: resolvedGlobs.ignore,
    patterns: resolvedGlobs.specs,
    root: rootPath,
  });
  const glossaryPaths = globFiles({
    ignore: resolvedGlobs.ignore,
    patterns: resolvedGlobs.glossary,
    root: rootPath,
  });
  const termDirs = uniqueSorted(
    glossaryPaths.filter((path) => basename(path) === termIndexFile).map(dirname),
  );

  return {
    globs: resolvedGlobs,
    glossary: termDirs
      .filter((termDir) => parentTermPath({ termDir, termDirs }) === undefined)
      .map((termDir) => termNode({ files: glossaryPaths, termDir, termDirs })),
    root: rootPath,
    schemaVersion: discoveredTreeSchemaVersion,
    specs: specPaths.map(specFile),
  };
}

function withDefaultGlobs(globs: DiscoverGlobs): ResolvedDiscoverGlobs {
  return {
    glossary: globs.glossary ?? defaultDiscoverGlobs.glossary,
    ignore: globs.ignore ?? defaultDiscoverGlobs.ignore,
    specs: globs.specs ?? defaultDiscoverGlobs.specs,
  };
}

function globFiles(input: GlobInput): readonly string[] {
  return uniqueSorted(
    globSync(input.patterns, {
      cwd: input.root,
      dot: true,
      ignore: input.ignore,
      onlyFiles: true,
    }).flatMap((path) => boundaryRelativePath({ path, root: input.root })),
  );
}

function boundaryRelativePath(input: {
  readonly path: string;
  readonly root: string;
}): readonly string[] {
  const absolutePath = isAbsolute(input.path) ? input.path : resolve(input.root, input.path);
  const relative = toPosix(relativePath(input.root, absolutePath));

  return insideBoundary(relative) ? [relative] : [];
}

function insideBoundary(path: string): boolean {
  return path !== "" && path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

function specFile(path: string): SpecFile {
  return {
    name: path.endsWith(".spec.md") ? basename(path, ".spec.md") : basename(path),
    path,
  };
}

function termNode(input: {
  readonly files: readonly string[];
  readonly termDir: string;
  readonly termDirs: readonly string[];
}): TermNode {
  return {
    ancestry: ancestryFor({ termDir: input.termDir, termDirs: input.termDirs }),
    children: input.termDirs
      .filter((termDir) => parentTermPath({ termDir, termDirs: input.termDirs }) === input.termDir)
      .map((termDir) =>
        termNode({
          files: input.files,
          termDir,
          termDirs: input.termDirs,
        }),
      ),
    entries: entriesFor({ files: input.files, termDir: input.termDir }),
    name: termName(input.termDir),
    path: input.termDir,
  };
}

function entriesFor(input: {
  readonly files: readonly string[];
  readonly termDir: string;
}): TermEntries {
  return {
    indexMd: existingPath({
      candidates: [joinPath(input.termDir, termIndexFile)],
      files: input.files,
    }),
    handler: existingPath({
      candidates: handlerEntryPaths.map((entry) => joinPath(input.termDir, entry)),
      files: input.files,
    }),
    context: existingPath({
      candidates: contextEntryPaths.map((entry) => joinPath(input.termDir, entry)),
      files: input.files,
    }),
  };
}

function existingPath(input: {
  readonly candidates: readonly string[];
  readonly files: readonly string[];
}): string | undefined {
  return input.candidates.find((candidate) => input.files.includes(candidate));
}

function ancestryFor(input: {
  readonly termDir: string;
  readonly termDirs: readonly string[];
}): readonly TermAncestor[] {
  return [...parentDirectories(input.termDir), input.termDir]
    .filter((termDir) => input.termDirs.includes(termDir))
    .map((termDir) => ({
      name: termName(termDir),
      path: termDir,
    }));
}

function parentTermPath(input: {
  readonly termDir: string;
  readonly termDirs: readonly string[];
}): string | undefined {
  return parentDirectories(input.termDir)
    .filter((termDir) => input.termDirs.includes(termDir))
    .at(-1);
}

function parentDirectories(path: string): readonly string[] {
  const parent = dirname(path);

  return parent === "." || parent === path ? [] : [...parentDirectories(parent), parent];
}

function termName(path: string): string {
  return basename(path);
}

function joinPath(...parts: readonly string[]): string {
  return posix.join(...parts);
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort(compareStable);
}

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function toPosix(path: string): string {
  return path.split("\\").join("/");
}
