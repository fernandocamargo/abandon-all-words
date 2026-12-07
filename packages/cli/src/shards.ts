import { sortBy } from "ramda";

export type ShardInput<Item, Output> = {
  readonly concurrency: number;
  readonly items: readonly Item[];
  readonly run: (item: Item) => Promise<Output>;
};

type IndexedOutput<Output> = {
  readonly index: number;
  readonly output: Output;
};

type IndexedItem<Item> = {
  readonly index: number;
  readonly item: Item;
};

export async function runDocumentShards<Item, Output>(
  input: ShardInput<Item, Output>,
): Promise<readonly Output[]> {
  const indexed = input.items.map((item, index) => ({ index, item }));
  const shards = shardItems({
    concurrency: input.concurrency,
    items: indexed,
  });
  const results = await Promise.all(
    shards.map((shard) =>
      runShard({
        items: shard,
        run: input.run,
      }),
    ),
  );

  return sortBy((result) => result.index, results.flat()).map((result) => result.output);
}

function runShard<Item, Output>(input: {
  readonly items: readonly IndexedItem<Item>[];
  readonly run: (item: Item) => Promise<Output>;
}): Promise<readonly IndexedOutput<Output>[]> {
  const [head, ...tail] = input.items;

  if (head === undefined) {
    return Promise.resolve([]);
  }

  return input.run(head.item).then((output) =>
    runShard({
      items: tail,
      run: input.run,
    }).then((rest) => [{ index: head.index, output }, ...rest]),
  );
}

function shardItems<Item>(input: {
  readonly concurrency: number;
  readonly items: readonly IndexedItem<Item>[];
}): readonly (readonly IndexedItem<Item>[])[] {
  const size = Math.max(1, Math.min(input.concurrency, input.items.length || 1));
  const empty: readonly (readonly IndexedItem<Item>[])[] = Array.from({ length: size }, () => []);

  return input.items
    .reduce<
      readonly (readonly IndexedItem<Item>[])[]
    >((shards, item, index) => shards.map((shard, shardIndex) => (shardIndex === index % size ? [...shard, item] : shard)), empty)
    .filter((shard) => shard.length > 0);
}
