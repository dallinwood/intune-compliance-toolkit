import { describe, expect, it } from 'vitest'
import type { RuleRow } from '../../types/rule-row'
import { macosComplianceGenerator } from './macosCompliance'
import { generatorFor, isOutputSupported, isOutputSupportedOn, isPlatformSupported } from './registry'

function row(overrides: { sourceName: string; status: string; checkTypes: string[] }): RuleRow {
  return {
    sourceName: overrides.sourceName,
    assessment: { status: overrides.status },
    checkTypes: overrides.checkTypes,
  } as unknown as RuleRow
}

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
})

describe('macOS compliance generator', () => {
  it('accepts automated mscp rows with a bash or zsh check', () => {
    expect(macosComplianceGenerator.canGenerateRow(row({ sourceName: 'mscp', status: 'automated', checkTypes: ['bash'] }))).toBe(true)
    expect(macosComplianceGenerator.canGenerateRow(row({ sourceName: 'mscp', status: 'automated', checkTypes: ['zsh'] }))).toBe(true)
    expect(macosComplianceGenerator.canGenerateRow(row({ sourceName: 'mscp', status: 'automated', checkTypes: ['powershell'] }))).toBe(false)
    expect(macosComplianceGenerator.canGenerateRow(row({ sourceName: 'mscp', status: 'manual', checkTypes: ['bash'] }))).toBe(false)
    expect(macosComplianceGenerator.canGenerateRow(row({ sourceName: 'cac_cis_rhel9', status: 'automated', checkTypes: ['bash'] }))).toBe(false)
  })
})
