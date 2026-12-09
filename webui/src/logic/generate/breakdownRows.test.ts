import { describe, expect, it } from 'vitest'
import { groupBreakdownRowsByFramework } from './breakdownRows'

describe('groupBreakdownRowsByFramework', () => {
  it('gathers benchmark rows under their framework in first-appearance order', () => {
    const sections = groupBreakdownRowsByFramework([
      { groupKey: 'ism|e8_ml1', count: 10 },
      { groupKey: 'nist|moderate', count: 5 },
      { groupKey: 'ism|e8_ml2', count: 20 },
    ])
    expect(sections).toEqual([
      {
        framework: 'ism',
        rows: [
          { groupKey: 'ism|e8_ml1', benchmark: 'e8_ml1', count: 10 },
          { groupKey: 'ism|e8_ml2', benchmark: 'e8_ml2', count: 20 },
        ],
      },
      { framework: 'nist', rows: [{ groupKey: 'nist|moderate', benchmark: 'moderate', count: 5 }] },
    ])
  })

  it('keeps a whole-framework row as a single row with no benchmark', () => {
    expect(groupBreakdownRowsByFramework([{ groupKey: 'mscp', count: 7 }])).toEqual([
      { framework: 'mscp', rows: [{ groupKey: 'mscp', benchmark: null, count: 7 }] },
    ])
  })
})
