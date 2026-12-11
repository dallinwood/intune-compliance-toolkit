import { beforeEach, describe, expect, it } from 'vitest'
import type { Applicability } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { platformGroupById, setPlatformGroups } from '../platformGroups'
import { committedPlatformGroup, committedPlatformGroups, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions } from '../testRuleFixtures'
import { macosComplianceGenerator } from './macosCompliance'
import { windowsComplianceGenerator } from './windowsCompliance'
import { windowsRemediationGenerator } from './windowsRemediation'
import { generatorFor, isOutputSupported, isOutputSupportedOn, isPlatformSupported, unsupportedOutputs } from './registry'

function row(overrides: { applicability: Applicability; status: string; checkTypes: string[] }): RuleRow {
  return {
    applicability: overrides.applicability,
    assessment: { status: overrides.status },
    checkTypes: overrides.checkTypes,
  } as unknown as RuleRow
}

const MACOS_APPLICABILITY = applicabilityOfVersions({ 'macOS 27.0': [] })

beforeEach(installCommittedPlatformGroups)

describe('generator registry', () => {
  it('offers compliance on macOS and Windows, and remediation on neither yet', () => {
    expect(generatorFor('compliance', 'macos')).toBe(macosComplianceGenerator)
    expect(generatorFor('compliance', 'windows')).toBe(windowsComplianceGenerator)
    expect(generatorFor('remediation', 'macos')).toBeNull()
    expect(generatorFor('remediation', 'windows')).toBe(windowsRemediationGenerator)
    expect(generatorFor('configuration', 'macos')).toBeNull()
    expect(generatorFor('configuration', 'windows')).toBeNull()
  })

  it('derives support', () => {
    expect(isOutputSupported('compliance')).toBe(true)
    expect(isOutputSupported('remediation')).toBe(true)
    expect(isOutputSupported('configuration')).toBe(false)
    expect(isOutputSupportedOn('remediation', 'macos')).toBe(false)
    expect(isOutputSupportedOn('remediation', 'windows')).toBe(true)
    expect(isOutputSupportedOn('compliance', 'macos')).toBe(true)
    expect(isOutputSupportedOn('compliance', 'windows')).toBe(true)
    expect(isPlatformSupported('windows', ['compliance'])).toBe(true)
    expect(isPlatformSupported('windows', ['remediation'])).toBe(true)
    expect(isPlatformSupported('macos', ['remediation'])).toBe(false)
    expect(isPlatformSupported('macos', ['compliance'])).toBe(true)
    expect(isPlatformSupported('macos', [])).toBe(false)
  })

  it('reports the chosen outputs that no chosen platform builds', () => {
    expect(unsupportedOutputs(['compliance', 'remediation'], ['macos'])).toEqual(['remediation'])
    expect(unsupportedOutputs(['compliance', 'remediation'], ['macos', 'windows'])).toEqual([])
    expect(unsupportedOutputs(['compliance'], [])).toEqual(['compliance'])
  })

  it('offers no generator for an output the platforms file leaves out', () => {
    const macosWithoutOutputs = { ...committedPlatformGroup('macos'), outputs: {} }
    const windowsWithoutOutputs = { ...committedPlatformGroup('windows'), outputs: {} }
    setPlatformGroups([macosWithoutOutputs, windowsWithoutOutputs])
    expect(generatorFor('compliance', 'macos')).toBeNull()
    expect(generatorFor('compliance', 'windows')).toBeNull()
    expect(isOutputSupported('compliance')).toBe(false)
  })

  it('picks the generator by intune platform, whatever the group is called', () => {
    setPlatformGroups([...committedPlatformGroups(), { ...committedPlatformGroup('macos'), id: 'macos_lab', label: 'Lab Macs' }])
    expect(generatorFor('compliance', 'macos_lab')).toBe(macosComplianceGenerator)
  })
})

describe('macOS compliance generator', () => {
  it('accepts automated rows on the platform with a check in one of its compliance languages', () => {
    const macos = platformGroupById('macos')
    const canGenerate = (applicability: Applicability, status: string, checkTypes: string[]) =>
      macosComplianceGenerator.canGenerateRow(row({ applicability, status, checkTypes }), macos)
    expect(canGenerate(MACOS_APPLICABILITY, 'automated', ['bash'])).toBe(true)
    expect(canGenerate(MACOS_APPLICABILITY, 'automated', ['zsh'])).toBe(true)
    expect(canGenerate(MACOS_APPLICABILITY, 'automated', ['powershell'])).toBe(false)
    expect(canGenerate(MACOS_APPLICABILITY, 'manual', ['bash'])).toBe(false)
    expect(canGenerate(applicabilityOfVersions({ 'Linux RHEL-9': [] }), 'automated', ['bash'])).toBe(false)
  })
})

describe('Windows compliance generator', () => {
  it('accepts automated rows on the platform with a check in one of its compliance languages', () => {
    const windows = platformGroupById('windows')
    const windowsApplicability = applicabilityOfVersions({ 'Windows 11': [] })
    const canGenerate = (applicability: Applicability, status: string, checkTypes: string[]) =>
      windowsComplianceGenerator.canGenerateRow(row({ applicability, status, checkTypes }), windows)
    expect(canGenerate(windowsApplicability, 'automated', ['powershell'])).toBe(true)
    expect(canGenerate(windowsApplicability, 'automated', ['goss'])).toBe(false)
    expect(canGenerate(windowsApplicability, 'manual', ['powershell'])).toBe(false)
    expect(canGenerate(applicabilityOfVersions({ 'Windows Server-2022': [] }), 'automated', ['powershell'])).toBe(false)
    expect(canGenerate(MACOS_APPLICABILITY, 'automated', ['powershell'])).toBe(false)
  })
})
