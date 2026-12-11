import { describe, expect, it } from 'vitest'
import { allSettledWithLimit } from './allSettledWithLimit'

describe('allSettledWithLimit', () => {
  it('settles every item in item order, keeping failures', async () => {
    const settlements = await allSettledWithLimit([1, 2, 3], 2, async (item) => {
      if (item === 2) throw new Error('two failed')
      return item * 10
    })

    expect(settlements).toEqual([
      { status: 'fulfilled', value: 10 },
      { status: 'rejected', reason: new Error('two failed') },
      { status: 'fulfilled', value: 30 },
    ])
  })

  it('never runs more than the limit at once', async () => {
    let running = 0
    let mostRunning = 0
    await allSettledWithLimit(Array.from({ length: 20 }, (_, position) => position), 3, async () => {
      running += 1
      mostRunning = Math.max(mostRunning, running)
      await new Promise((resolve) => setTimeout(resolve, 1))
      running -= 1
    })

    expect(mostRunning).toBe(3)
  })

  it('settles an empty list straight away', async () => {
    expect(await allSettledWithLimit([], 4, async () => 1)).toEqual([])
  })
})
