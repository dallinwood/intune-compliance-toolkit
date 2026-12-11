import { beforeEach, describe, expect, it } from 'vitest'
import type { SelectionMap } from '../selectionEntry'
import type { Odv } from '../../types/library'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions, inlineRule, macosCheck, ruleCheck } from '../testRuleFixtures'
import { committedVocabularyIndex } from '../testVocabularyFixtures'
import { benchmarkFill, defaultValuesFilter, neededEntries, valueCounts, ruleValueLabel, valueLabel, valueRuleEntries } from './valueStep'

function numberOdv(overrides: Partial<Odv> = {}): Odv {
  return {
    name: 'value',
    datatype: 'number',
    description: 'Example',
    validation: { min: 1, max: 100 },
    recommended: 15,
    by_benchmark: {},
    quoting: 'unquoted',
    ...overrides,
  }
}

function ruleWith(upstreamId: string, odv: Odv) {
  return inlineRule({ upstreamId, overrides: { odvs: [odv] } })
}

function storedValue(ruleId: string, value: string | number): SelectionMap {
  return { [ruleId]: { ref: { id: ruleId, path: `${ruleId}.json` }, enabled: false, odvValues: { value } } }
}

const NO_PLATFORM = () => undefined

describe('valueRuleEntries', () => {
  beforeEach(installCommittedPlatformGroups)

  it("checks each rule's values on its own platform", () => {
    const stringOdv = numberOdv({ datatype: 'string', validation: null, recommended: 'x' })
    const macosRule = inlineRule({
      upstreamId: 'on_macos',
      overrides: {
        odvs: [stringOdv],
        applicability: applicabilityOfVersions({ 'macOS 27.0': [] }),
        check: macosCheck(ruleCheck('echo $ODV_value', { type: 'string', value: 'PASS' })),
      },
    })
    const windowsRule = inlineRule({ upstreamId: 'on_windows', overrides: { odvs: [stringOdv], applicability: applicabilityOfVersions({ 'Windows 11': [] }) } })
    const selections = { ...storedValue(macosRule.id, 'C:\\Temp'), ...storedValue(windowsRule.id, 'C:\\Temp') }
    const platformOfRule = (ruleId: string) => committedPlatformGroup(ruleId === macosRule.id ? 'macos' : 'windows')

    expect(valueRuleEntries([macosRule, windowsRule], selections, platformOfRule).map((entry) => entry.status)).toEqual(['needed', 'set'])
  })

  it('checks values the way the chosen platform will use them', () => {
    const stringOdv = numberOdv({ datatype: 'string', validation: null, recommended: 'x' })
    const rule = inlineRule({
      upstreamId: 'on_both',
      overrides: {
        odvs: [stringOdv],
        applicability: applicabilityOfVersions({ 'macOS 27.0': [], 'Windows 11': [] }),
        check: macosCheck(ruleCheck('echo $ODV_value', { type: 'string', value: 'PASS' })),
      },
    })
    const backslashValue = storedValue(rule.id, 'C:\\Temp')

    expect(valueRuleEntries([rule], backslashValue, () => committedPlatformGroup('macos'))[0].status).toBe('needed')
    expect(valueRuleEntries([rule], backslashValue, () => committedPlatformGroup('windows'))[0].status).toBe('set')
  })

  it('marks a rule with no default and no stored value as needed', () => {
    const rule = ruleWith('no_default', numberOdv({ recommended: null as unknown as number }))

    expect(valueRuleEntries([rule], {}, NO_PLATFORM)).toEqual([
      { ruleId: rule.id, status: 'needed', odvStatuses: [{ name: 'value', status: 'needed' }] },
    ])
  })

  it('marks a rule that only has its default as default', () => {
    const rule = ruleWith('with_default', numberOdv())

    expect(valueRuleEntries([rule], {}, NO_PLATFORM)[0].status).toBe('default')
  })

  it('treats an invalid stored value as needed', () => {
    const rule = ruleWith('bad_stored', numberOdv({ recommended: null as unknown as number }))

    expect(valueRuleEntries([rule], storedValue(rule.id, 5000), NO_PLATFORM)[0].status).toBe('needed')
  })

  it('marks a stored value equal to the default as default', () => {
    const rule = ruleWith('stored_default', numberOdv())

    expect(valueRuleEntries([rule], storedValue(rule.id, '15'), NO_PLATFORM)[0].status).toBe('default')
  })

  it('marks a usable stored value as set', () => {
    const rule = ruleWith('good_stored', numberOdv())

    expect(valueRuleEntries([rule], storedValue(rule.id, 20), NO_PLATFORM)[0].status).toBe('set')
  })

  it('is needed when any one of several values is needed', () => {
    const rule = inlineRule({
      upstreamId: 'two_values',
      overrides: { odvs: [numberOdv({ name: 'first' }), numberOdv({ name: 'second', recommended: null as unknown as number })] },
    })

    const [entry] = valueRuleEntries([rule], {}, NO_PLATFORM)

    expect(entry.status).toBe('needed')
    expect(entry.odvStatuses.map((odvStatus) => odvStatus.status)).toEqual(['default', 'needed'])
  })
})

describe('valueRuleEntries agrees with the generator', () => {
  it('treats an invalid stored value as needed even when a default exists', () => {
    const rule = ruleWith('bad_stored_with_default', numberOdv({ recommended: 6 }))

    expect(valueRuleEntries([rule], storedValue(rule.id, "12'"), NO_PLATFORM)[0].status).toBe('needed')
  })

  it('treats a default that fails validation as needed', () => {
    const rule = ruleWith('bad_default', numberOdv({ recommended: 5000 }))

    expect(valueRuleEntries([rule], {}, NO_PLATFORM)[0].status).toBe('needed')
  })
})

describe('neededEntries and valueCounts', () => {
  const needed = { ruleId: 'needed', status: 'needed' as const, odvStatuses: [] }
  const leftOutNeeded = { ruleId: 'left_out', status: 'needed' as const, odvStatuses: [] }
  const set = { ruleId: 'set', status: 'set' as const, odvStatuses: [] }
  const settledDefault = { ruleId: 'default', status: 'default' as const, odvStatuses: [] }
  const entries = [needed, leftOutNeeded, set, settledDefault]
  const overrides = { left_out: 'exclude' as const }

  it('lists only needed rules that are not left out', () => {
    expect(neededEntries(entries, overrides)).toEqual([needed])
  })

  it('counts a left-out rule as left out, not as needed or default', () => {
    expect(valueCounts(entries, overrides)).toEqual({ needed: 1, set: 1, default: 1, leftOut: 1 })
  })
})

describe('defaultValuesFilter', () => {
  it('opens on needed when any exist, else all', () => {
    const needed = { ruleId: 'a', status: 'needed' as const, odvStatuses: [] }
    const settled = { ruleId: 'b', status: 'default' as const, odvStatuses: [] }

    expect(defaultValuesFilter([settled, needed])).toBe('needed')
    expect(defaultValuesFilter([settled])).toBe('all')
    expect(defaultValuesFilter([])).toBe('all')
  })
})

describe('benchmarkFill', () => {
  it('benchmarkFill skips values that fail validation', () => {
    const valid = ruleWith('fill_valid', numberOdv({ by_benchmark: { cis_lvl1: '12' } }))
    const invalid = ruleWith('fill_invalid', numberOdv({ by_benchmark: { cis_lvl1: 5000 } }))
    const otherBenchmark = ruleWith('fill_other', numberOdv({ by_benchmark: { stig: 9 } }))
    const fetchedRules = [valid, invalid, otherBenchmark].map((rule) => ({ ref: { id: rule.id, path: `${rule.id}.json` }, rule }))

    const fill = benchmarkFill(fetchedRules, 'cis_lvl1', {}, {})

    expect(fill).toEqual([{ ref: fetchedRules[0].ref, name: 'value', value: 12 }])
  })

  it('keeps values the user set and skips rules left out of the download', () => {
    const setByUser = ruleWith('fill_set', numberOdv({ by_benchmark: { cis_lvl1: 12 } }))
    const leftOut = ruleWith('fill_left_out', numberOdv({ by_benchmark: { cis_lvl1: 12 } }))
    const invalidStored = ruleWith('fill_invalid_stored', numberOdv({ by_benchmark: { cis_lvl1: 12 } }))
    const fetchedRules = [setByUser, leftOut, invalidStored].map((rule) => ({ ref: { id: rule.id, path: `${rule.id}.json` }, rule }))
    const selections = { ...storedValue(setByUser.id, 30), ...storedValue(invalidStored.id, 'abc') }

    const fill = benchmarkFill(fetchedRules, 'cis_lvl1', selections, { [leftOut.id]: 'exclude' })

    expect(fill).toEqual([{ ref: fetchedRules[2].ref, name: 'value', value: 12 }])
  })
})

describe('valueLabel', () => {
  const vocabularyIndex = committedVocabularyIndex()
  const odvWithBenchmarks = numberOdv({ by_benchmark: { cis_lvl1: 15, cis_lvl2: 10 } })

  it('returns Default for no stored value and for the recommended value', () => {
    expect(valueLabel(odvWithBenchmarks, null, vocabularyIndex)).toEqual({ kind: 'default', label: 'Default' })
    expect(valueLabel(odvWithBenchmarks, '15', vocabularyIndex)).toEqual({ kind: 'default', label: 'Default' })
  })

  it('returns the benchmark label for a preset value', () => {
    const result = valueLabel(odvWithBenchmarks, '10', vocabularyIndex)

    expect(result).toEqual({ kind: 'preset', label: 'CIS Level 2' })
  })

  it('returns Custom for a typed value', () => {
    expect(valueLabel(odvWithBenchmarks, 33, vocabularyIndex)).toEqual({ kind: 'custom', label: 'Custom' })
  })

  it('uses the first benchmark label when a value is shared by two benchmarks', () => {
    const odv = numberOdv({ by_benchmark: { cis_lvl1: 15, cis_lvl2: 10, stig: 10 } })

    expect(valueLabel(odv, 10, vocabularyIndex)).toEqual({ kind: 'preset', label: 'CIS Level 2' })
  })
})

describe('ruleValueLabel', () => {
  const vocabularyIndex = committedVocabularyIndex()
  const presetOdv = (name: string) => numberOdv({ name, by_benchmark: { cis_lvl2: 10 } })

  function twoValueRule() {
    return inlineRule({ upstreamId: 'two_labels', overrides: { odvs: [presetOdv('first'), presetOdv('second')] } })
  }

  it('is custom when any value is custom, even next to a preset', () => {
    expect(ruleValueLabel(twoValueRule(), { first: 10, second: 33 }, vocabularyIndex)).toEqual({ kind: 'custom', label: 'Custom' })
  })

  it('is the preset when a preset sits next to a default', () => {
    expect(ruleValueLabel(twoValueRule(), { first: 10 }, vocabularyIndex)).toEqual({ kind: 'preset', label: 'CIS Level 2' })
  })

  it('is default when nothing is stored', () => {
    expect(ruleValueLabel(twoValueRule(), {}, vocabularyIndex)).toEqual({ kind: 'default', label: 'Default' })
  })
})
