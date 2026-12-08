import { describe, expect, it } from 'vitest'
import type { RuleRow } from '../../types/rule-row'
import { EMPTY_VOCABULARY_INDEX } from '../vocabulary'
import { frameworkCards } from './frameworkCatalog'
import { platformById } from './platforms'

function row(sourceName: string, benchmarks: string[]): RuleRow {
  return {
    ref: { id: `${sourceName}.rule`, path: `${sourceName}.rule.json` },
    title: 'rule',
    targetKeys: [],
    section: 's',
    sectionPath: ['s'],
    sourceName,
    releaseTag: 'r1',
    assessment: { status: 'automated', manual_reason: null },
    architecture: null,
    applicability: [],
    scopeKeys: [],
    benchmarks,
    tags: [],
    hasOdv: false,
    checkTypes: ['bash'],
    remediationTypes: [],
  }
}

describe('frameworkCards', () => {
  it('groups E8 under ASD and 800-53 Moderate under NIST even when mscp rows carry it', () => {
    const rows = [
      row('mscp', ['nist_800_53_moderate', 'e8_ml1']),
      row('asd_e4eit', ['e8_ml1']),
      row('nist_800_53', ['nist_800_53_moderate']),
    ]
    const cards = frameworkCards(rows, platformById('macos'), EMPTY_VOCABULARY_INDEX)
    expect(cards.map((card) => [card.benchmark, card.group])).toEqual([
      ['e8_ml1', 'ASD'],
      ['nist_800_53_moderate', 'NIST'],
    ])
  })

  it('offers CIS Level 1 under Platform benchmarks for macOS', () => {
    const cards = frameworkCards([row('mscp', ['cis_lvl1'])], platformById('macos'), EMPTY_VOCABULARY_INDEX)
    expect(cards).toEqual([{ benchmark: 'cis_lvl1', label: 'cis_lvl1', group: 'Platform benchmarks' }])
  })

  it('never offers Windows Server or Linux benchmarks', () => {
    const rows = [
      row('lockdown_cis_windows2022', ['server_only_benchmark']),
      row('cac_cis_rhel9', ['linux_only_benchmark']),
    ]
    expect(frameworkCards(rows, platformById('macos'), EMPTY_VOCABULARY_INDEX)).toEqual([])
    expect(frameworkCards(rows, platformById('windows'), EMPTY_VOCABULARY_INDEX)).toEqual([])
  })
})
