import { beforeEach, describe, expect, it } from 'vitest'
import type { Applicability } from '../types/library'
import type { RuleRow } from '../types/rule-row'
import { generatedCheckItem } from './checkPlan'
import {
  groupMatchesVersionKey,
  groupTargets,
  isRowOnGroup,
  parsePlatformsFile,
  platformGroupById,
  platformGroups,
  scriptLanguagesOf,
} from './platformGroups'
import { committedPlatformGroups, installCommittedPlatformGroups, readCommittedPlatformsJson } from './testPlatformFixtures'
import { applicabilityOfVersions, inlineRule, ruleCheck } from './testRuleFixtures'

function rowWith(sourceName: string, applicability: Applicability): RuleRow {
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
    applicability,
    scopeKeys: [],
    benchmarks: [],
    tags: [],
    hasOdv: false,
    checkTypes: [],
    remediationTypes: [],
  }
}

beforeEach(installCommittedPlatformGroups)

describe('platform groups', () => {
  it('lists the committed groups in file order', () => {
    expect(platformGroups().map((group) => [group.id, group.label])).toEqual([
      ['macos', 'macOS'],
      ['windows', 'Windows'],
    ])
    expect(platformGroupById('windows')).toEqual({
      id: 'windows',
      label: 'Windows',
      terms: ['Windows 11', 'Windows 10'],
      intunePlatform: 'windows',
      outputs: { compliance: ['powershell'], remediation: ['powershell'] },
      systemContextMarkers: ['HKCU:', 'HKEY_CURRENT_USER'],
    })
  })

  it('throws for an unknown id', () => {
    expect(() => platformGroupById('linux')).toThrow('Unknown platform: "linux".')
  })

  it('bare target term matches every version', () => {
    const macos = platformGroupById('macos')
    expect(groupMatchesVersionKey(macos, 'macOS', '15.0')).toBe(true)
    expect(groupMatchesVersionKey(macos, 'macOS', '27.0')).toBe(true)
    expect(groupMatchesVersionKey(macos, 'macOS', null)).toBe(true)
  })

  it('version key term matches only that version', () => {
    const windows = platformGroupById('windows')
    expect(groupMatchesVersionKey(windows, 'Windows', '11')).toBe(true)
    expect(groupMatchesVersionKey(windows, 'Windows', '10')).toBe(true)
    expect(groupMatchesVersionKey(windows, 'Windows', '8.1')).toBe(false)
    expect(groupMatchesVersionKey(windows, 'Windows', null)).toBe(false)
  })

  it('server versions are not matched by Windows terms', () => {
    const windows = platformGroupById('windows')
    expect(groupMatchesVersionKey(windows, 'Windows', 'Server-2022')).toBe(false)
    expect(isRowOnGroup(rowWith('lockdown_cis_windows2022', applicabilityOfVersions({ 'Windows Server-2022': [] })), windows)).toBe(false)
  })

  it('a new source with matching targets is on the platform', () => {
    const row = rowWith('acme_windows', applicabilityOfVersions({ 'Windows 11': [] }))
    expect(isRowOnGroup(row, platformGroupById('windows'))).toBe(true)
    expect(isRowOnGroup(row, platformGroupById('macos'))).toBe(false)
  })

  it('an untargeted row is on no platform', () => {
    const row = rowWith('asd_ism', [{ target: null, version: null, benchmarks: [] }])
    expect(platformGroups().some((group) => isRowOnGroup(row, group))).toBe(false)
  })

  it('names the bare targets and the script languages of a group', () => {
    expect(groupTargets(platformGroupById('windows'))).toEqual(['Windows'])
    expect(groupTargets(platformGroupById('macos'))).toEqual(['macOS'])
    expect([...scriptLanguagesOf(platformGroupById('macos'))]).toEqual(['bash', 'zsh'])
    expect([...scriptLanguagesOf(platformGroupById('windows'))]).toEqual(['powershell'])
  })

  it('generatedCheckItem picks the first item in a group language', () => {
    const gossItem = { name: 'Goss', language: 'goss' as const, default: ruleCheck('goss', null), by_version: {} }
    const powershellItem = { name: 'PowerShell', language: 'powershell' as const, default: ruleCheck('exit 0', null), by_version: {} }
    const rule = inlineRule({
      overrides: { applicability: applicabilityOfVersions({ 'Windows 11': [] }), check: { Windows: [gossItem, powershellItem] } },
    })
    expect(generatedCheckItem(rule)).toBe(powershellItem)
  })

  it('generatedCheckItem ignores a rule on no platform', () => {
    const powershellItem = { name: null, language: 'powershell' as const, default: ruleCheck('exit 0', null), by_version: {} }
    const rule = inlineRule({
      overrides: { applicability: applicabilityOfVersions({ 'Windows Server-2022': [] }), check: { Windows: [powershellItem] } },
    })
    expect(generatedCheckItem(rule)).toBeNull()
  })
})

describe('parsePlatformsFile', () => {
  it('parses the committed file into camelCase groups', () => {
    expect(committedPlatformGroups().map((group) => group.intunePlatform)).toEqual(['macos', 'windows'])
  })

  it('parse rejects an unknown intune platform', () => {
    const file = readCommittedPlatformsJson() as { platforms: Record<string, unknown>[] }
    file.platforms[0].intune_platform = 'linux'
    expect(parsePlatformsFile(file)).toEqual({ error: 'platforms[0].intune_platform must be "macos" or "windows"' })
  })

  it('rejects a file that is not an object', () => {
    expect(parsePlatformsFile([])).toEqual({ error: 'the file must hold a JSON object' })
  })

  it('rejects a duplicate id', () => {
    const file = readCommittedPlatformsJson() as { platforms: Record<string, unknown>[] }
    file.platforms[1].id = 'macos'
    expect(parsePlatformsFile(file)).toEqual({ error: 'platforms[1].id "macos" is already used' })
  })
})
