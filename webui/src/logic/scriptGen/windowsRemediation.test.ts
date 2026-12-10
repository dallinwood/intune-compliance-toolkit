import { describe, expect, it } from 'vitest'
import { isPlainAscii } from '../odv'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateDetectionScript, generateRemediationScript } from './windowsRemediation'

function fakePlan(settingName: string, checkScript = 'exit 0', fixScript: string | null = 'exit 0'): PowerShellRulePlan {
  return { kind: 'powershell', id: settingName, title: `Fake ${settingName}`, settingName, checkScript, fixScript, odvValues: {}, touchesUserSettings: false }
}

describe('generateDetectionScript', () => {
  const script = generateDetectionScript([fakePlan('first_rule', 'exit 1'), fakePlan('second_rule')])

  it('relaunches in 64-bit PowerShell and embeds each check without its fix', () => {
    expect(script).toContain('SysNative')
    expect(script).toContain("@'\nexit 1\n'@")
    expect(script).not.toContain('Fixed')
  })

  it('reports failing rules, trimmed to the 2,048 character output limit', () => {
    expect(script).toContain('Not compliant (')
    expect(script).toContain('Compliant (')
    expect(script).toContain('2048')
    expect(script).toContain('more')
  })

  it('lets a single rule pass its own exit code and output through', () => {
    const single = generateDetectionScript([fakePlan('only_rule', "Write-Output 'detail'\nexit 3")])
    expect(single).not.toContain('Not compliant')
    expect(single).toContain('exit $exitCode')
    expect(single).not.toContain('*> $null')
  })

  it('is plain ASCII', () => {
    expect(isPlainAscii(script)).toBe(true)
  })
})

describe('generateRemediationScript', () => {
  const script = generateRemediationScript([fakePlan('first_rule', 'exit 1', 'exit 0'), fakePlan('second_rule')])

  it('embeds the check and the fix of every rule', () => {
    expect(script).toContain('SysNative')
    expect(script.match(/^'@$/gm)).toHaveLength(4)
  })

  it('runs the fix only for a failing check and checks again afterwards', () => {
    expect(script).toContain('Fixed')
    expect(script).toContain('still failing')
  })

  it('never restarts or shuts down the device', () => {
    expect(script).not.toMatch(/Restart-Computer|shutdown/i)
  })

  it('refuses a plan that has no fix script', () => {
    expect(() => generateRemediationScript([fakePlan('no_fix', 'exit 0', null)])).toThrow(/no_fix/)
  })
})
