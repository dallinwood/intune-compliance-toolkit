import { beforeEach, describe, expect, it } from 'vitest'
import type { Applicability } from '../types/library'
import type { RuleRow } from '../types/rule-row'
import { generatedCheckChoice, generatedCheckItem } from './checkPlan'
import {
  firstChosenGroupOfRow,
  groupMatchesVersionKey,
  groupTargets,
  isRowOnGroup,
  parsePlatformsFile,
  platformGroupById,
  platformGroups,
  scriptLanguagesOf,
  type PlatformGroup,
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

  it('finds the first chosen group a row is on', () => {
    const windows = platformGroupById('windows')
    const macos = platformGroupById('macos')
    const onBoth = rowWith('acme', applicabilityOfVersions({ 'macOS 27.0': [], 'Windows 11': [] }))
    expect(firstChosenGroupOfRow(onBoth, [macos, windows])?.id).toBe('macos')
    expect(firstChosenGroupOfRow(onBoth, [windows])?.id).toBe('windows')
    expect(firstChosenGroupOfRow(rowWith('acme', applicabilityOfVersions({ 'macOS 27.0': [] })), [windows])).toBeUndefined()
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
    expect(groupTargets(platformGroupById('windows'))).toEqual(['Windows', 'Windows 11', 'Windows 10'])
    expect(groupTargets(platformGroupById('macos'))).toEqual(['macOS'])
    expect([...scriptLanguagesOf(platformGroupById('macos'))]).toEqual(['bash', 'zsh'])
    expect([...scriptLanguagesOf(platformGroupById('windows'))]).toEqual(['powershell'])
  })

  it('reads a term with a space both as a version key and as a bare target', () => {
    const office: PlatformGroup = { ...platformGroupById('windows'), terms: ['Microsoft 365', 'Windows 11'] }
    expect(groupTargets(office)).toEqual(['Microsoft', 'Microsoft 365', 'Windows', 'Windows 11'])
    const powershellItem = { name: null, language: 'powershell' as const, default: ruleCheck('exit 0', null), by_version: {} }
    const rule = inlineRule({
      overrides: { applicability: [{ target: 'Microsoft 365', version: null, benchmarks: [] }], check: { 'Microsoft 365': [powershellItem] } },
    })
    expect(generatedCheckItem(rule, office)).toBe(powershellItem)
  })

  it('generatedCheckItem picks the first item in a group language', () => {
    const gossItem = { name: 'Goss', language: 'goss' as const, default: ruleCheck('goss', null), by_version: {} }
    const powershellItem = { name: 'PowerShell', language: 'powershell' as const, default: ruleCheck('exit 0', null), by_version: {} }
    const rule = inlineRule({
      overrides: { applicability: applicabilityOfVersions({ 'Windows 11': [] }), check: { Windows: [gossItem, powershellItem] } },
    })
    expect(generatedCheckItem(rule)).toBe(powershellItem)
  })

  it('generatedCheckItem follows the platform it is given for a rule on two platforms', () => {
    const bashItem = { name: 'Bash', language: 'bash' as const, default: ruleCheck('echo pass', null), by_version: {} }
    const powershellItem = { name: 'PowerShell', language: 'powershell' as const, default: ruleCheck('exit 0', null), by_version: {} }
    const rule = inlineRule({
      overrides: {
        applicability: applicabilityOfVersions({ 'macOS 27.0': [], 'Windows 11': [] }),
        check: { macOS: [bashItem], Windows: [powershellItem] },
      },
    })
    expect(generatedCheckItem(rule, platformGroupById('windows'))).toBe(powershellItem)
    expect(generatedCheckItem(rule, platformGroupById('macos'))).toBe(bashItem)
    expect(generatedCheckChoice(rule, platformGroupById('windows'))).toEqual({ target: 'Windows', item: powershellItem })
  })

  it("generatedCheckItem uses only the chosen output's languages when it is given one", () => {
    const zshItem = { name: 'Zsh', language: 'zsh' as const, default: ruleCheck('echo zsh', null), by_version: {} }
    const bashItem = { name: 'Bash', language: 'bash' as const, default: ruleCheck('echo bash', null), by_version: {} }
    const lab: PlatformGroup = { ...platformGroupById('macos'), outputs: { compliance: ['bash'], remediation: ['zsh'] } }
    const rule = inlineRule({ overrides: { check: { macOS: [zshItem, bashItem] } } })
    expect(generatedCheckItem(rule, lab, 'compliance')).toBe(bashItem)
    expect(generatedCheckItem(rule, lab, 'remediation')).toBe(zshItem)
    expect(generatedCheckItem(rule, lab)).toBe(zshItem)
    expect(generatedCheckItem(rule, lab, 'configuration')).toBeNull()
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

  it('rejects a term listed under two platforms', () => {
    const file = readCommittedPlatformsJson() as { platforms: Record<string, unknown>[] }
    file.platforms[1].terms = ['Windows 11', 'macOS']
    expect(parsePlatformsFile(file)).toEqual({ error: 'platforms[1].terms: "macOS" is already listed under "macos"' })
  })

  it('rejects a duplicate id', () => {
    const file = readCommittedPlatformsJson() as { platforms: Record<string, unknown>[] }
    file.platforms[1].id = 'macos'
    expect(parsePlatformsFile(file)).toEqual({ error: 'platforms[1].id "macos" is already used' })
  })
})
