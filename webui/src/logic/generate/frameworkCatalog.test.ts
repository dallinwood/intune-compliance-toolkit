import { describe, expect, it } from 'vitest'
import type { ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { EMPTY_VOCABULARY_INDEX } from '../vocabulary'
import { frameworkOptions } from './frameworkCatalog'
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

function source(name: string, displayName: string): ManifestSource {
  return { name, display_name: displayName } as ManifestSource
}

const SOURCES: ManifestSource[] = [
  source('mscp', 'NIST macOS Security Compliance Project'),
  source('lockdown_cis_windows11', 'CIS Windows 11 (ansible-lockdown)'),
  source('lockdown_cis_windows2022', 'CIS Windows Server 2022 (ansible-lockdown)'),
  source('cac_cis_rhel9', 'CIS Red Hat Enterprise Linux 9 (ComplianceAsCode)'),
  source('asd_ism', 'ASD Information Security Manual'),
  source('asd_e4eit', 'ASD Essentials for enterprise IT'),
  source('nist_800_53', 'NIST SP 800-53 Rev. 5'),
  source('nist_800_171', 'NIST SP 800-171 Rev. 3'),
]

describe('frameworkOptions', () => {
  it('offers mSCP then the control frameworks for macOS', () => {
    const rows = [row('mscp', ['cis_lvl1']), row('asd_ism', ['e8_ml1']), row('nist_800_53', ['nist_800_53_moderate'])]
    const options = frameworkOptions(rows, SOURCES, platformById('macos'), EMPTY_VOCABULARY_INDEX)
    expect(options.map((option) => [option.sourceName, option.kind, option.label])).toEqual([
      ['mscp', 'platform', 'NIST macOS Security Compliance Project'],
      ['asd_ism', 'control', 'ASD Information Security Manual'],
      ['asd_e4eit', 'control', 'ASD Essentials for enterprise IT'],
      ['nist_800_53', 'control', 'NIST SP 800-53 Rev. 5'],
      ['nist_800_171', 'control', 'NIST SP 800-171 Rev. 3'],
    ])
  })

  it("lists each framework's own benchmarks", () => {
    const rows = [
      row('mscp', ['nist_800_53_moderate', 'cis_lvl1', 'e8_ml1']),
      row('asd_e4eit', ['e8_ml1']),
      row('nist_800_53', ['nist_800_53_moderate']),
    ]
    const options = frameworkOptions(rows, SOURCES, platformById('macos'), EMPTY_VOCABULARY_INDEX)
    const benchmarkCodes = (sourceName: string) => options.find((option) => option.sourceName === sourceName)?.benchmarks.map((benchmark) => benchmark.code)
    expect(benchmarkCodes('mscp')).toEqual(['cis_lvl1', 'e8_ml1', 'nist_800_53_moderate'])
    expect(benchmarkCodes('asd_e4eit')).toEqual(['e8_ml1'])
    expect(benchmarkCodes('nist_800_53')).toEqual(['nist_800_53_moderate'])
    expect(benchmarkCodes('asd_ism')).toEqual([])
  })

  it('never offers Windows Server or Linux sources', () => {
    const rows = [row('lockdown_cis_windows2022', ['server_only_benchmark']), row('cac_cis_rhel9', ['linux_only_benchmark'])]
    for (const platformId of ['macos', 'windows'] as const) {
      const sourceNames = frameworkOptions(rows, SOURCES, platformById(platformId), EMPTY_VOCABULARY_INDEX).map((option) => option.sourceName)
      expect(sourceNames).not.toContain('lockdown_cis_windows2022')
      expect(sourceNames).not.toContain('cac_cis_rhel9')
    }
    expect(frameworkOptions(rows, SOURCES, platformById('windows'), EMPTY_VOCABULARY_INDEX)[0].sourceName).toBe('lockdown_cis_windows11')
  })
})
