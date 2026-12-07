import type {
  Heading,
  List,
  ListItem,
  Nodes,
  Paragraph,
  Root,
  Table,
  TableCell,
  TableRow,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Point, Position } from "unist";

import type {
  SourceAnchor,
  SourceDocument,
  SurfaceArtifact,
  SurfaceBlock,
  SurfaceHeading,
  SurfaceListItem,
  SurfaceParagraph,
  SurfaceTable,
  SurfaceTableCell,
  SurfaceTableRow,
} from "./types.js";

type HeadingFrame = {
  readonly depth: number;
  readonly text: string;
};

type WalkContext = {
  readonly sourcePath: string;
  readonly blocks: readonly SurfaceBlock[];
  readonly headingStack: readonly HeadingFrame[];
  readonly counters: Record<string, number>;
};

type BlockResult<T extends SurfaceBlock = SurfaceBlock> = {
  readonly context: WalkContext;
  readonly block: T;
};

type CounterInput = {
  readonly context: WalkContext;
  readonly prefix: string;
};

type CounterResult = {
  readonly context: WalkContext;
  readonly id: string;
};

type ListItemInput = {
  readonly node: ListItem;
  readonly ordered: boolean;
};

type TableRowsInput = {
  readonly context: WalkContext;
  readonly rows: readonly TableRow[];
};

type TableRowsResult = {
  readonly context: WalkContext;
  readonly rows: readonly SurfaceTableRow[];
};

type TableRowResult = {
  readonly context: WalkContext;
  readonly row: SurfaceTableRow;
};

type TableCellInput = {
  readonly cell: TableCell;
  readonly rowId: string;
  readonly index: number;
};

export function parse(document: SourceDocument): SurfaceArtifact {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(document.content);
  const context = tree.children.reduce(visitRootBlock, initialContext(document.path));

  return {
    schemaVersion: "surface/v0",
    source: {
      path: document.path,
      lineCount: countLines(document.content),
    },
    blocks: context.blocks,
  };
}

function initialContext(sourcePath: string): WalkContext {
  return {
    sourcePath,
    blocks: [],
    headingStack: [],
    counters: {},
  };
}

function visitRootBlock(context: WalkContext, node: Root["children"][number]): WalkContext {
  switch (node.type) {
    case "heading":
      return append(toHeading(node, context));
    case "paragraph":
      return append(toParagraph(node, context));
    case "list":
      return visitList(context, node);
    case "table":
      return append(toTable(node, context));
    default:
      return context;
  }
}

function visitList(context: WalkContext, list: List): WalkContext {
  return list.children.reduce(
    (next, node) => append(toListItem({ node, ordered: Boolean(list.ordered) }, next)),
    context,
  );
}

function toHeading(node: Heading, context: WalkContext): BlockResult<SurfaceHeading> {
  const text = nodeText(node);
  const counted = nextId({ context, prefix: "heading" });
  const headingStack = [
    ...counted.context.headingStack.filter((heading) => heading.depth < node.depth),
    { depth: node.depth, text },
  ];
  const next = {
    ...counted.context,
    headingStack,
  };

  return {
    context: next,
    block: {
      id: counted.id,
      kind: "heading",
      depth: node.depth,
      text,
      anchor: anchorFor(node, next.sourcePath),
      headingPath: headingPath(next),
    },
  };
}

function toParagraph(node: Paragraph, context: WalkContext): BlockResult<SurfaceParagraph> {
  const counted = nextId({ context, prefix: "paragraph" });

  return {
    context: counted.context,
    block: {
      id: counted.id,
      kind: "paragraph",
      text: nodeText(node),
      anchor: anchorFor(node, counted.context.sourcePath),
      headingPath: headingPath(counted.context),
    },
  };
}

function toListItem(input: ListItemInput, context: WalkContext): BlockResult<SurfaceListItem> {
  const counted = nextId({ context, prefix: "listItem" });

  return {
    context: counted.context,
    block: {
      id: counted.id,
      kind: "listItem",
      text: nodeText(input.node),
      ordered: input.ordered,
      anchor: anchorFor(input.node, counted.context.sourcePath),
      headingPath: headingPath(counted.context),
    },
  };
}

function toTable(node: Table, context: WalkContext): BlockResult<SurfaceTable> {
  const counted = nextId({ context, prefix: "table" });
  const result = tableRows({ context: counted.context, rows: node.children });
  const [header, ...bodyRows] = result.rows;

  return {
    context: result.context,
    block: {
      id: counted.id,
      kind: "table",
      anchor: anchorFor(node, result.context.sourcePath),
      headingPath: headingPath(result.context),
      header: header?.cells ?? [],
      rows: bodyRows,
    },
  };
}

function tableRows(input: TableRowsInput): TableRowsResult {
  return input.rows.reduce<TableRowsResult>(
    (result, row) => {
      const next = toTableRow(row, result.context);

      return {
        context: next.context,
        rows: [...result.rows, next.row],
      };
    },
    { context: input.context, rows: [] },
  );
}

function toTableRow(row: TableRow, context: WalkContext): TableRowResult {
  const counted = nextId({ context, prefix: "tableRow" });

  return {
    context: counted.context,
    row: {
      id: counted.id,
      anchor: anchorFor(row, counted.context.sourcePath),
      cells: row.children.map((cell, index) =>
        toTableCell({ cell, rowId: counted.id, index }, counted.context),
      ),
    },
  };
}

function toTableCell(input: TableCellInput, context: WalkContext): SurfaceTableCell {
  return {
    id: `${input.rowId}:cell-${String(input.index + 1)}`,
    anchor: anchorFor(input.cell, context.sourcePath),
    text: nodeText(input.cell),
  };
}

function nodeText(node: Nodes): string {
  if ("value" in node && typeof node.value === "string") {
    return node.value.trim();
  }

  if ("children" in node && Array.isArray(node.children)) {
    return node.children
      .map((child) => nodeText(child as Nodes))
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return "";
}

function anchorFor(
  node: { readonly position?: Position | undefined },
  sourcePath: string,
): SourceAnchor {
  if (!node.position) {
    throw new Error(`Markdown node in ${sourcePath} is missing source position metadata.`);
  }

  return {
    path: sourcePath,
    start: pointFor(node.position.start),
    end: pointFor(node.position.end),
  };
}

function pointFor(point: Point): SourceAnchor["start"] {
  if (point.offset === undefined) {
    return {
      line: point.line,
      column: point.column,
    };
  }

  return {
    line: point.line,
    column: point.column,
    offset: point.offset,
  };
}

function headingPath(context: WalkContext): readonly string[] {
  return context.headingStack.map((heading) => heading.text);
}

function append(result: BlockResult): WalkContext {
  return {
    ...result.context,
    blocks: [...result.context.blocks, result.block],
  };
}

function nextId(input: CounterInput): CounterResult {
  const value = (input.context.counters[input.prefix] ?? 0) + 1;

  return {
    context: {
      ...input.context,
      counters: {
        ...input.context.counters,
        [input.prefix]: value,
      },
    },
    id: `${input.prefix}-${String(value)}`,
  };
}

function countLines(content: string): number {
  if (content.length === 0) {
    return 0;
  }

  return content.split(/\r\n|\r|\n/).length;
}
