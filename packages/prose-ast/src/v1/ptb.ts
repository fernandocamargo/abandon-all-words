export type PtbTree = {
  readonly cat: string;
  readonly children: readonly PtbChild[];
};

export type PtbChild = PtbTree | string;

type ParseState = {
  readonly index: number;
  readonly tokens: readonly string[];
};

type ParseResult<T> = {
  readonly state: ParseState;
  readonly value: T;
};

export function parsePtb(input: string): PtbTree {
  const tokens = input.match(/\(|\)|[^\s()]+/gu) ?? [];
  const result = parseTree({ index: 0, tokens });

  if (result.state.index !== tokens.length) {
    throw new Error(`Unexpected PTB token "${tokens[result.state.index] ?? ""}".`);
  }

  return result.value;
}

export function isPreterminal(tree: PtbTree): boolean {
  return tree.children.length === 1 && typeof tree.children[0] === "string";
}

function parseTree(state: ParseState): ParseResult<PtbTree> {
  const open = state.tokens[state.index];

  if (open !== "(") {
    throw new Error(`Expected "(" in PTB parse, found "${open ?? ""}".`);
  }

  const cat = state.tokens[state.index + 1];

  if (cat === undefined || cat === "(" || cat === ")") {
    throw new Error("Expected category label in PTB parse.");
  }

  const result = parseChildren({
    children: [],
    state: {
      ...state,
      index: state.index + 2,
    },
  });

  return {
    state: result.state,
    value: {
      cat,
      children: result.value,
    },
  };
}

function parseChildren(input: {
  readonly children: readonly PtbChild[];
  readonly state: ParseState;
}): ParseResult<readonly PtbChild[]> {
  const token = input.state.tokens[input.state.index];

  if (token === undefined) {
    throw new Error("Unclosed PTB tree.");
  }

  if (token === ")") {
    return {
      state: {
        ...input.state,
        index: input.state.index + 1,
      },
      value: input.children,
    };
  }

  if (token === "(") {
    const child = parseTree(input.state);

    return parseChildren({
      children: [...input.children, child.value],
      state: child.state,
    });
  }

  return parseChildren({
    children: [...input.children, token],
    state: {
      ...input.state,
      index: input.state.index + 1,
    },
  });
}
