import type { Nodes } from "mdast";
import type { Point, Position } from "unist";

import type { SourceAnchor } from "@aaw/core/source/types";

import type { SourcePoint } from "./types.js";

type Entry = {
  readonly char: string;
  readonly point: SourcePoint;
};

export type RenderedText = {
  readonly text: string;
  readonly points: readonly SourcePoint[];
};

export type SentenceSpan = {
  readonly text: string;
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly anchor: SourceAnchor;
  readonly points: readonly SourcePoint[];
};

type Segment = {
  readonly segment: string;
  readonly index: number;
};

type RawValueState = {
  readonly entries: readonly Entry[];
  readonly point: SourcePoint;
};

export function anchorFor(input: {
  readonly node: { readonly position?: Position | undefined };
  readonly sourcePath: string;
}): SourceAnchor {
  if (!input.node.position) {
    throw new Error(`Markdown node in ${input.sourcePath} is missing source position metadata.`);
  }

  return {
    path: input.sourcePath,
    start: pointFor(input.node.position.start),
    end: pointFor(input.node.position.end),
  };
}

export function render(node: Nodes): RenderedText {
  return rendered(raw(node));
}

export function renderedAnchor(input: {
  readonly anchor: SourceAnchor;
  readonly rendered: RenderedText;
}): SourceAnchor {
  return rangeAnchor({
    anchor: input.anchor,
    end: input.rendered.text.length,
    points: input.rendered.points,
    text: input.rendered.text,
    start: 0,
  });
}

export function rangeAnchor(input: {
  readonly anchor: SourceAnchor;
  readonly end: number;
  readonly points: readonly SourcePoint[] | undefined;
  readonly start: number;
  readonly text: string;
}): SourceAnchor {
  const start = input.points?.[input.start];
  const lastPoint = input.points?.[input.end - 1];
  const lastChar = input.text[input.end - 1];

  if (start === undefined || lastPoint === undefined || lastChar === undefined) {
    return input.anchor;
  }

  return {
    path: input.anchor.path,
    start,
    end: advance({ point: lastPoint, char: lastChar }),
  };
}

export function sentenceSpans(input: {
  readonly anchor: SourceAnchor;
  readonly language: string;
  readonly rendered: RenderedText;
}): readonly SentenceSpan[] {
  const segmenter = new Intl.Segmenter(input.language, { granularity: "sentence" });

  return Array.from(segmenter.segment(input.rendered.text)).flatMap((segment, index) =>
    sentenceSpan({
      anchor: input.anchor,
      index,
      rendered: input.rendered,
      segment,
    }),
  );
}

export function startsInside(input: {
  readonly inner: SourceAnchor;
  readonly outer: SourceAnchor;
}): boolean {
  return (
    compare(input.outer.start, input.inner.start) <= 0 &&
    compare(input.inner.start, input.outer.end) < 0
  );
}

export function pointFor(point: Point): SourcePoint {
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

function sentenceSpan(input: {
  readonly anchor: SourceAnchor;
  readonly index: number;
  readonly rendered: RenderedText;
  readonly segment: Segment;
}): readonly SentenceSpan[] {
  const bounds = trimmed({
    start: input.segment.index,
    text: input.segment.segment,
  });

  if (bounds.start >= bounds.end) {
    return [];
  }

  return [
    {
      text: input.rendered.text.slice(bounds.start, bounds.end),
      index: input.index,
      start: bounds.start,
      end: bounds.end,
      anchor: rangeAnchor({
        anchor: input.anchor,
        end: bounds.end,
        points: input.rendered.points,
        text: input.rendered.text,
        start: bounds.start,
      }),
      points: input.rendered.points.slice(bounds.start, bounds.end),
    },
  ];
}

function trimmed(input: { readonly start: number; readonly text: string }): {
  readonly start: number;
  readonly end: number;
} {
  const prefix = /^\s*/u.exec(input.text)?.[0].length ?? 0;
  const suffix = /\s*$/u.exec(input.text)?.[0].length ?? 0;

  return {
    start: input.start + prefix,
    end: input.start + input.text.length - suffix,
  };
}

function rendered(entries: readonly Entry[]): RenderedText {
  const cleaned = trimRight(
    entries.reduce(append, { text: "", points: [] } satisfies RenderedText),
  );

  return cleaned;
}

function append(result: RenderedText, entry: Entry): RenderedText {
  if (/\s/u.test(entry.char)) {
    return appendSpace({ entry, result });
  }

  const previous = withoutSpaceBeforePunctuation({ char: entry.char, result });

  return {
    text: `${previous.text}${entry.char}`,
    points: [...previous.points, entry.point],
  };
}

function appendSpace(input: {
  readonly entry: Entry;
  readonly result: RenderedText;
}): RenderedText {
  if (input.result.text.length === 0 || input.result.text.endsWith(" ")) {
    return input.result;
  }

  return {
    text: `${input.result.text} `,
    points: [...input.result.points, input.entry.point],
  };
}

function withoutSpaceBeforePunctuation(input: {
  readonly char: string;
  readonly result: RenderedText;
}): RenderedText {
  return punctuation(input.char) && input.result.text.endsWith(" ")
    ? trimRight(input.result)
    : input.result;
}

function trimRight(value: RenderedText): RenderedText {
  return value.text.endsWith(" ")
    ? {
        text: value.text.slice(0, -1),
        points: value.points.slice(0, -1),
      }
    : value;
}

function punctuation(char: string): boolean {
  return [",", ".", ";", ":", "!", "?"].includes(char);
}

function raw(node: Nodes): readonly Entry[] {
  if (node.type === "break") {
    return rawValue({
      position: node.position,
      value: "\n",
    });
  }

  if (node.type === "image" || node.type === "imageReference") {
    return rawValue({
      position: node.position,
      startShift: 2,
      value: node.alt ?? "",
    });
  }

  if (node.type === "footnoteReference") {
    return rawValue({
      position: node.position,
      startShift: 2,
      value: node.identifier,
    });
  }

  if ("value" in node && typeof node.value === "string") {
    return rawValue({
      position: node.position,
      startShift: valueStartShift(node),
      value: node.value,
    });
  }

  return children(node).flatMap(raw);
}

function rawValue(input: {
  readonly position?: Position | undefined;
  readonly startShift?: number | undefined;
  readonly value: string;
}): readonly Entry[] {
  if (!input.position) {
    return [];
  }

  const start = shift({
    amount: input.startShift ?? 0,
    point: pointFor(input.position.start),
  });

  return input.value.split("").reduce<RawValueState>(
    (result, char) => ({
      entries: [
        ...result.entries,
        {
          char,
          point: result.point,
        },
      ],
      point: advance({ point: result.point, char }),
    }),
    {
      entries: [],
      point: start,
    },
  ).entries;
}

function valueStartShift(node: Nodes & { readonly value: string }): number {
  if (node.type !== "inlineCode" || node.position === undefined) {
    return 0;
  }

  // mdast inlineCode positions include the surrounding backtick fence, but node.value does not.
  const sourceLength = positionedLength(node.position);

  if (sourceLength === undefined) {
    return 1;
  }

  const extra = sourceLength - node.value.length;

  return extra > 0 ? Math.max(1, Math.floor(extra / 2)) : 0;
}

function positionedLength(position: Position): number | undefined {
  if (position.start.offset !== undefined && position.end.offset !== undefined) {
    return position.end.offset - position.start.offset;
  }

  if (position.start.line === position.end.line) {
    return position.end.column - position.start.column;
  }

  return undefined;
}

function children(node: Nodes): readonly Nodes[] {
  return "children" in node && Array.isArray(node.children)
    ? (node.children as readonly Nodes[])
    : [];
}

function shift(input: { readonly amount: number; readonly point: SourcePoint }): SourcePoint {
  return input.amount <= 0
    ? input.point
    : Array.from({ length: input.amount }).reduce<SourcePoint>(
        (point) => advance({ point, char: "`" }),
        input.point,
      );
}

function advance(input: { readonly point: SourcePoint; readonly char: string }): SourcePoint {
  return {
    line: input.char === "\n" ? input.point.line + 1 : input.point.line,
    column: input.char === "\n" ? 1 : input.point.column + 1,
    ...(input.point.offset === undefined ? {} : { offset: input.point.offset + 1 }),
  };
}

function compare(left: SourcePoint, right: SourcePoint): number {
  if (left.offset !== undefined && right.offset !== undefined) {
    return left.offset - right.offset;
  }

  if (left.line !== right.line) {
    return left.line - right.line;
  }

  return left.column - right.column;
}
