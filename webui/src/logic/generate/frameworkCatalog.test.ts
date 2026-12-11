import { beforeEach, describe, expect, it } from 'vitest'
import type { Applicability, ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { EMPTY_VOCABULARY_INDEX } from '../vocabulary'
import { frameworkOptions } from './frameworkCatalog'
import { platformGroupById } from '../platformGroups'
import { installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions } from '../testRuleFixtures'

const NO_TARGET: Applicability = [{ target: null, version: null, benchmarks: [] }]

const APPLICABILITY_BY_SOURCE: Record<string, Applicability> = {
  mscp: applicabilityOfVersions({ 'macOS 27.0': [] }),
  lockdown_cis_windows11: applicabilityOfVersions({ 'Windows 11': [] }),
  lockdown_cis_windows2022: applicabilityOfVersions({ 'Windows Server-2022': [] }),
  cac_cis_rhel9: applicabilityOfVersions({ 'Linux RHEL-9': [] }),
}

function row(sourceName: string, benchmarks: string[], applicability: Applicability = APPLICABILITY_BY_SOURCE[sourceName] ?? NO_TARGET): RuleRow {
  const targetKeys = [...new Set(applicability.map((entry) => entry.target ?? 'none'))]
  return {
    ref: { id: `${sourceName}.rule`, path: `${sourceName}.rule.json` },
    title: 'rule',
    targetKeys,
    section: 's',
    sectionPath: ['s'],
    sourceName,
    releaseTag: 'r1',
    assessment: { status: 'automated', manual_reason: null },
    architecture: null,
    applicability,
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

beforeEach(installCommittedPlatformGroups)

const EVERY_SOURCE_ROWS = SOURCES.map((candidate) => row(candidate.name, []))

describe('frameworkOptions', () => {
  it('offers mSCP then the control frameworks for macOS', () => {
    const options = frameworkOptions(EVERY_SOURCE_ROWS, SOURCES, [platformGroupById('macos')], EMPTY_VOCABULARY_INDEX)
    expect(options.map((option) => [option.sourceName, option.kind, option.label])).toEqual([
      ['mscp', 'platform', 'NIST macOS Security Compliance Project'],
      ['asd_ism', 'control', 'ASD Information Security Manual'],
      ['asd_e4eit', 'control', 'ASD Essentials for enterprise IT'],
      ['nist_800_53', 'control', 'NIST SP 800-53 Rev. 5'],
      ['nist_800_171', 'control', 'NIST SP 800-171 Rev. 3'],
    ])
  })

  it('control frameworks are the sources with untargeted rules', () => {
    const rows = [
      row('acme_controls', [], NO_TARGET),
      row('controls_with_custom_script', [], NO_TARGET),
      row('controls_with_custom_script', [], [{ target: 'Windows', version: null, benchmarks: [] }]),
      row('acme_server', [], applicabilityOfVersions({ 'Windows Server-2022': [] })),
    ]
    const sources = [
      source('acme_controls', 'Acme controls'),
      source('controls_with_custom_script', 'Controls with a custom script'),
      source('acme_server', 'Acme Server'),
      source('empty_source', 'Empty'),
    ]
    const options = frameworkOptions(rows, sources, [platformGroupById('windows')], EMPTY_VOCABULARY_INDEX)
    expect(options.map((option) => [option.sourceName, option.kind])).toEqual([
      ['acme_controls', 'control'],
      ['controls_with_custom_script', 'control'],
    ])
  })

  it('platform frameworks come from rows on the group', () => {
    const rows = [...EVERY_SOURCE_ROWS, row('acme_windows', [], applicabilityOfVersions({ 'Windows 10': [] }))]
    const sources = [...SOURCES, source('acme_windows', 'Acme Windows')]
    const platformSources = frameworkOptions(rows, sources, [platformGroupById('windows')], EMPTY_VOCABULARY_INDEX)
      .filter((option) => option.kind === 'platform')
      .map((option) => option.sourceName)
    expect(platformSources).toEqual(['lockdown_cis_windows11', 'acme_windows'])
  })

  it("lists each framework's own benchmarks", () => {
    const rows = [
      row('mscp', ['nist_800_53_moderate', 'cis_lvl1', 'e8_ml1']),
      row('asd_e4eit', ['e8_ml1']),
      row('nist_800_53', ['nist_800_53_moderate']),
      row('asd_ism', []),
    ]
    const options = frameworkOptions(rows, SOURCES, [platformGroupById('macos')], EMPTY_VOCABULARY_INDEX)
    const benchmarkCodes = (sourceName: string) => options.find((option) => option.sourceName === sourceName)?.benchmarks.map((benchmark) => benchmark.code)
    expect(benchmarkCodes('mscp')).toEqual(['cis_lvl1', 'e8_ml1', 'nist_800_53_moderate'])
    expect(benchmarkCodes('asd_e4eit')).toEqual(['e8_ml1'])
    expect(benchmarkCodes('nist_800_53')).toEqual(['nist_800_53_moderate'])
    expect(benchmarkCodes('asd_ism')).toEqual([])
  })

  it('never offers Windows Server or Linux sources', () => {
    const rows = [
      ...EVERY_SOURCE_ROWS,
      row('lockdown_cis_windows2022', ['server_only_benchmark']),
      row('cac_cis_rhel9', ['linux_only_benchmark']),
    ]
    for (const platformId of ['macos', 'windows']) {
      const sourceNames = frameworkOptions(rows, SOURCES, [platformGroupById(platformId)], EMPTY_VOCABULARY_INDEX).map((option) => option.sourceName)
      expect(sourceNames).not.toContain('lockdown_cis_windows2022')
      expect(sourceNames).not.toContain('cac_cis_rhel9')
    }
    expect(frameworkOptions(rows, SOURCES, [platformGroupById('windows')], EMPTY_VOCABULARY_INDEX)[0].sourceName).toBe('lockdown_cis_windows11')
  })

  it('lists a source with rules on several chosen platforms once, as a platform framework', () => {
    const rows = [
      row('acme_fleet', ['shared_benchmark'], applicabilityOfVersions({ 'macOS 27.0': [] })),
      row('acme_fleet', ['shared_benchmark'], applicabilityOfVersions({ 'Windows 11': [] })),
      row('asd_ism', []),
    ]
    const sources = [source('acme_fleet', 'Acme fleet'), source('asd_ism', 'ASD Information Security Manual')]
    const options = frameworkOptions(rows, sources, [platformGroupById('macos'), platformGroupById('windows')], EMPTY_VOCABULARY_INDEX)
    expect(options.map((option) => [option.sourceName, option.kind])).toEqual([
      ['acme_fleet', 'platform'],
      ['asd_ism', 'control'],
    ])
  })

  it('offers the platform frameworks of every chosen platform', () => {
    const groups = [platformGroupById('macos'), platformGroupById('windows')]
    const platformSources = frameworkOptions(EVERY_SOURCE_ROWS, SOURCES, groups, EMPTY_VOCABULARY_INDEX)
      .filter((option) => option.kind === 'platform')
      .map((option) => option.sourceName)
    expect(platformSources).toEqual(['mscp', 'lockdown_cis_windows11'])
  })
})
