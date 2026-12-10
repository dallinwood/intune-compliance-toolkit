import { describe, expect, it } from 'vitest'
import { isPlainAscii } from '../odv'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateWindowsDiscoveryScript } from './windowsDiscovery'

function fakePowerShellPlan(settingName: string, checkScript: string): PowerShellRulePlan {
  return {
    kind: 'powershell',
    id: `fake.${settingName}`,
    title: `Fake ${settingName}`,
    settingName,
    checkScript,
    fixScript: null,
    odvValues: {},
    touchesUserSettings: false,
    upstreamId: settingName,
    licenseNotice: 'Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.',
  }
}

describe('generateWindowsDiscoveryScript', () => {
  const script = generateWindowsDiscoveryScript([fakePowerShellPlan('first_rule', 'exit 1'), fakePowerShellPlan('second_rule', 'exit 0\n')])
  const lines = script.split('\n')

  it('relaunches itself in 64-bit PowerShell', () => {
    expect(script).toContain('SysNative')
    expect(script).toContain('[Environment]::Is64BitProcess')
  })

  it('embeds each rule script in its own single-quoted here-string', () => {
    expect(lines.filter((line) => line.endsWith("@'"))).toHaveLength(2)
    expect(lines.filter((line) => line === "'@")).toHaveLength(2)
    expect(script).toContain("$ruleScripts['first_rule'] = @'\nexit 1\n'@")
    expect(script).toContain("$ruleScripts['second_rule'] = @'\nexit 0\n'@")
  })

  it('removes its temp folder in finally and ends with one compressed JSON line', () => {
    expect(script).toContain('finally')
    expect(script).toContain('$hash = [ordered]@{}')
    expect(lines.filter((line) => line !== '').at(-1)).toBe('return $hash | ConvertTo-Json -Compress')
  })

  it('credits each source in the header comment', () => {
    expect(generateWindowsDiscoveryScript([fakePowerShellPlan('first_rule', 'exit 0')])).toContain(
      '# Source licence: Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.',
    )
  })

  it('is plain ASCII', () => {
    expect(isPlainAscii(script)).toBe(true)
  })
})
