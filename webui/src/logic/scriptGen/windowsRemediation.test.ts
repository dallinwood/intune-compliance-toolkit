import { describe, expect, it } from 'vitest'
import { isPlainAscii } from '../odv'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateDetectionScript, generateRemediationScript } from './windowsRemediation'

const FAKE_LICENSE_NOTICE = 'Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.'

function fakePlan(settingName: string, checkScript = 'exit 0', fixScript: string | null = 'exit 0'): PowerShellRulePlan {
  return { kind: 'powershell', id: settingName, title: `Fake ${settingName}`, settingName, checkScript, fixScript, odvValues: {}, touchesUserSettings: false, upstreamId: settingName, licenseNotice: FAKE_LICENSE_NOTICE }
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

  it('lets a single rule pass its output through and turns any failing exit code into 1', () => {
    const single = generateDetectionScript([fakePlan('only_rule', "Write-Output 'detail'\nexit 3")])
    expect(single).not.toContain('Not compliant')
    expect(single).toContain('exit ([int]($exitCode -ne 0))')
    expect(single).not.toContain('*> $null')
  })

  it('lists upstream ids, not internal ids, in its output', () => {
    const plan = { ...fakePlan('lockdown_cis_windows11_18_9_5'), id: 'lockdown_cis_windows11.18.9.5', upstreamId: '18.9.5' }
    const many = generateDetectionScript([plan, fakePlan('other_rule')])
    expect(many).toContain("$ruleIds['lockdown_cis_windows11_18_9_5'] = '18.9.5'")
    expect(many).not.toContain("= 'lockdown_cis_windows11.18.9.5'")
  })

  it('puts a licence notice in the header, one line per distinct source notice', () => {
    const other = { ...fakePlan('other_rule'), licenseNotice: 'Other Source: Other Holder, licensed under Other Licence (https://example.test/other).' }
    const header = generateDetectionScript([fakePlan('first_rule'), fakePlan('second_rule'), other]).split('\n').slice(0, 8).join('\n')
    expect(header.match(/# Source licence: Fake Source/g)).toHaveLength(1)
    expect(header).toContain('# Source licence: Other Source: Other Holder')
    expect(generateRemediationScript([fakePlan('first_rule')])).toContain('# Source licence: Fake Source: Fake Holder')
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
