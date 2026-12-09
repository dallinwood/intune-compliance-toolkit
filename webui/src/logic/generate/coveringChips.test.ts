import { describe, expect, it } from 'vitest'
import { coveringChips as buildChips } from './coveringChips'

const options = [
  { sourceName: 'asd_ism', label: 'ASD Information Security Manual', benchmarks: [{ code: 'e8_ml1', label: 'Essential Eight ML1' }, { code: 'e8_ml2', label: 'Essential Eight ML2' }] },
  { sourceName: 'mscp', label: 'macOS Security Compliance Project', benchmarks: [] },
]

const everyBenchmarkHasRules = new Map([['asd_ism', new Map([['e8_ml1', 5], ['e8_ml2', 3]])]])
const coveringChips = (input: Omit<Parameters<typeof buildChips>[0], 'benchmarkRuleCounts'>) =>
  buildChips({ ...input, benchmarkRuleCounts: everyBenchmarkHasRules })

describe('coveringChips', () => {
  it('shows one chip for the selected rules in that mode', () => {
    expect(coveringChips({ mode: 'selected', selectedCount: 3, frameworks: ['asd_ism'], benchmarks: [], options })).toEqual([
      { key: 'selected-rules', label: 'Your selected rules (3)', includes: [] },
    ])
  })

  it('lists the chosen benchmarks of a framework', () => {
    expect(coveringChips({ mode: 'frameworks', selectedCount: 0, frameworks: ['asd_ism'], benchmarks: ['e8_ml1'], options })).toEqual([
      { key: 'asd_ism', label: 'ASD Information Security Manual', includes: ['Essential Eight ML1'] },
    ])
  })

  it('says all of the framework, with its benchmarks, when none were chosen', () => {
    expect(coveringChips({ mode: 'frameworks', selectedCount: 0, frameworks: ['asd_ism'], benchmarks: [], options })).toEqual([
      { key: 'asd_ism', label: 'ASD Information Security Manual', includes: ['All of this framework', 'Essential Eight ML1', 'Essential Eight ML2'] },
    ])
  })

  it('says only all of the framework when it has no benchmarks', () => {
    expect(coveringChips({ mode: 'frameworks', selectedCount: 0, frameworks: ['mscp'], benchmarks: [], options })[0].includes).toEqual(['All of this framework'])
  })

  it('leaves out of the all-of-framework list a benchmark with no rules for the platform', () => {
    const counts = new Map([['asd_ism', new Map([['e8_ml1', 5], ['e8_ml2', 0]])]])
    expect(buildChips({ mode: 'frameworks', selectedCount: 0, frameworks: ['asd_ism'], benchmarks: [], options, benchmarkRuleCounts: counts })[0].includes).toEqual([
      'All of this framework',
      'Essential Eight ML1',
    ])
  })
})
