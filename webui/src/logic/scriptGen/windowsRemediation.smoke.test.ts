import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateDetectionScript } from './windowsRemediation'

// Starting Windows PowerShell is slow under full-suite load.
const REAL_POWERSHELL_TIMEOUT_MILLISECONDS = 60_000

const FAKE_LICENSE_NOTICE = 'Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.'

function fakePlan(settingName: string, checkScript: string): PowerShellRulePlan {
  return { kind: 'powershell', id: settingName, title: settingName, settingName, checkScript, fixScript: null, odvValues: {}, touchesUserSettings: false, upstreamId: settingName, licenseNotice: FAKE_LICENSE_NOTICE }
}

function runDetection(plans: PowerShellRulePlan[]): { exitCode: number | null; lines: string[] } {
  const directory = mkdtempSync(join(tmpdir(), 'windows-detection-'))
  try {
    const scriptPath = join(directory, 'detect.ps1')
    writeFileSync(scriptPath, generateDetectionScript(plans), { encoding: 'utf-8' })
    const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { encoding: 'utf-8' })
    return { exitCode: result.status, lines: result.stdout.split(/\r?\n/).filter((line) => line !== '') }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

// Runs only fake detection checks; a generated remediate.ps1 is never run on this machine.
describe.skipIf(process.platform !== 'win32')('generated Windows detection script in real PowerShell', () => {
  it(
    'names the failing rule and exits 1',
    () => {
      const { exitCode, lines } = runDetection([fakePlan('fake_fail', 'exit 1'), fakePlan('fake_pass', 'exit 0')])
      expect(exitCode).toBe(1)
      expect(lines).toEqual(['Not compliant (1): fake_fail'])
    },
    REAL_POWERSHELL_TIMEOUT_MILLISECONDS,
  )

  it(
    'exits 0 when every check passes',
    () => {
      const { exitCode, lines } = runDetection([fakePlan('fake_one', 'exit 0'), fakePlan('fake_two', 'exit 0')])
      expect(exitCode).toBe(0)
      expect(lines).toEqual(['Compliant (2 settings)'])
    },
    REAL_POWERSHELL_TIMEOUT_MILLISECONDS,
  )

  it(
    'trims 120 failing rules to 2,048 characters ending in "+K more"',
    () => {
      const plans = Array.from({ length: 120 }, (_, position) => fakePlan(`fake_rule_with_a_long_name_${position}`, 'exit 1'))
      const { exitCode, lines } = runDetection(plans)
      expect(exitCode).toBe(1)
      expect(lines).toHaveLength(1)
      expect(lines[0].length).toBeLessThanOrEqual(2048)
      expect(lines[0]).toMatch(/^Not compliant \(120\): fake_rule_with_a_long_name_0, fake_rule_with_a_long_name_1,/)
      expect(lines[0]).toMatch(/ \+\d+ more$/)
    },
    REAL_POWERSHELL_TIMEOUT_MILLISECONDS,
  )

  it(
    'passes a single rule output through and exits 1 for any failing exit code',
    () => {
      const { exitCode, lines } = runDetection([fakePlan('only_rule', "Write-Output 'own detail'\nexit 2")])
      expect(exitCode).toBe(1)
      expect(lines).toEqual(['own detail'])
    },
    REAL_POWERSHELL_TIMEOUT_MILLISECONDS,
  )
})
