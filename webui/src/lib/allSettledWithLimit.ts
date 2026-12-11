// Like Promise.allSettled over items.map(task), but with at most `limit` tasks running at once.
export async function allSettledWithLimit<Item, Result>(
  items: readonly Item[],
  limit: number,
  task: (item: Item) => Promise<Result>,
): Promise<PromiseSettledResult<Result>[]> {
  const settlements: PromiseSettledResult<Result>[] = new Array(items.length)
  let nextPosition = 0
  const runWorker = async () => {
    while (nextPosition < items.length) {
      const position = nextPosition
      nextPosition += 1
      try {
        settlements[position] = { status: 'fulfilled', value: await task(items[position]) }
      } catch (reason) {
        settlements[position] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runWorker))
  return settlements
}
