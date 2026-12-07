import { readdir, stat } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { sortBy } from "ramda";

export type MarkdownFile = {
  readonly filePath: string;
  readonly inputRoot: string;
  readonly sourcePath: string;
};

export async function markdownFilesFor(inputPath: string): Promise<readonly MarkdownFile[]> {
  const root = resolve(inputPath);
  const files = await discoverMarkdown(root);
  const inputRoot = await rootFor(root);

  return files.map((filePath) => ({
    filePath,
    inputRoot,
    sourcePath: normalizePath(relative(inputRoot, filePath) || basename(filePath)),
  }));
}

export function outputFilePath(input: {
  readonly filePath: string;
  readonly inputRoot: string;
  readonly outDir: string;
  readonly suffix: string;
}): string {
  const relativePath = relative(input.inputRoot, input.filePath) || basename(input.filePath);
  const normalized = normalizePath(relativePath).replace(/\.md$/iu, input.suffix);

  return join(input.outDir, normalized);
}

async function discoverMarkdown(inputPath: string): Promise<readonly string[]> {
  const metadata = await stat(inputPath);

  if (metadata.isDirectory()) {
    return markdownFiles(inputPath);
  }

  return markdownFile(inputPath) ? [inputPath] : [];
}

async function markdownFiles(dir: string): Promise<readonly string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const fullPath = join(dir, entry.name);

      if (entry.isDirectory()) {
        return markdownFiles(fullPath);
      }

      return Promise.resolve(markdownFile(fullPath) ? [fullPath] : []);
    }),
  );

  return sortBy((filePath) => filePath, nested.flat());
}

function markdownFile(path: string): boolean {
  return extname(path).toLowerCase() === ".md";
}

async function rootFor(path: string): Promise<string> {
  const metadata = await stat(path);

  return metadata.isDirectory() ? path : dirname(path);
}

function normalizePath(path: string): string {
  return path.split(sep).join("/");
}
