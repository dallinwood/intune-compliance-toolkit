import { beforeEach, describe, expect, it } from 'vitest'
import type { Applicability } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { platformGroupById, setPlatformGroups } from '../platformGroups'
import { committedPlatformGroup, committedPlatformGroups, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions } from '../testRuleFixtures'
import { macosComplianceGenerator } from './macosCompliance'
import { generatorFor, isOutputSupported, isOutputSupportedOn, isPlatformSupported } from './registry'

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
  it('only macOS compliance has a generator', () => {
    expect(generatorFor('compliance', 'macos')).not.toBeNull()
    expect(generatorFor('compliance', 'windows')).toBeNull()
    expect(generatorFor('remediation', 'macos')).toBeNull()
    expect(generatorFor('configuration', 'macos')).toBeNull()
  })

  it('derives support', () => {
    expect(isOutputSupported('compliance')).toBe(true)
    expect(isOutputSupported('remediation')).toBe(false)
    expect(isOutputSupportedOn('compliance', 'macos')).toBe(true)
    expect(isOutputSupportedOn('compliance', 'windows')).toBe(false)
    expect(isPlatformSupported('windows', ['compliance'])).toBe(false)
    expect(isPlatformSupported('macos', ['compliance'])).toBe(true)
    expect(isPlatformSupported('macos', [])).toBe(false)
  })

  it('offers no generator for an output the platforms file leaves out', () => {
    const macosWithoutOutputs = { ...committedPlatformGroup('macos'), outputs: {} }
    setPlatformGroups([macosWithoutOutputs, committedPlatformGroup('windows')])
    expect(generatorFor('compliance', 'macos')).toBeNull()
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
