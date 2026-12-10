import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateWindowsDiscoveryScript } from './windowsDiscovery'

// Starting Windows PowerShell is slow under full-suite load.
const REAL_POWERSHELL_TIMEOUT_MILLISECONDS = 60_000

const FAKE_LICENSE_NOTICE = 'Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.'

function fakePlan(settingName: string, checkScript: string): PowerShellRulePlan {
  return { kind: 'powershell', id: `fake.${settingName}`, title: settingName, settingName, checkScript, fixScript: null, odvValues: {}, touchesUserSettings: false, upstreamId: settingName, licenseNotice: FAKE_LICENSE_NOTICE }
}

// Runs only fake discovery checks; generated fix scripts are never run on this machine.
describe.skipIf(process.platform !== 'win32')('generated Windows discovery script in real PowerShell', () => {
  it(
    'reports every rule, even after one exits early or throws',
    () => {
      const directory = mkdtempSync(join(tmpdir(), 'windows-discovery-'))
      try {
        const scriptPath = join(directory, 'discovery.ps1')
        const script = generateWindowsDiscoveryScript([
          fakePlan('fake_fail', "Write-Output 'noise'\nexit 1"),
          fakePlan('fake_pass', 'exit 0'),
          fakePlan('fake_throw', "throw 'x'"),
        ])
        writeFileSync(scriptPath, script, { encoding: 'utf-8' })
        const stdout = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
          encoding: 'utf-8',
        })
        const lines = stdout.split(/\r?\n/).filter((line) => line !== '')
        expect(lines).toHaveLength(1)
        expect(JSON.parse(lines[0])).toEqual({ fake_fail: false, fake_pass: true, fake_throw: false })
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
    REAL_POWERSHELL_TIMEOUT_MILLISECONDS,
  )
})
