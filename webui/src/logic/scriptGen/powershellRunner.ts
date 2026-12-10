// Lines every generated Windows script shares: the 64-bit relaunch, the
// embedded rule scripts, and the helper that runs one of them and reports
// whether it passed.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goal 9 and Constraints.

// Intune starts custom compliance scripts in 32-bit PowerShell, which reads
// the redirected (WOW6432Node) registry; SysNative reaches the 64-bit host
// from a 32-bit process.
export const RELAUNCH_IN_64_BIT_LINES = [
  'if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess -and $PSCommandPath) {',
  "    $powerShell64 = Join-Path $env:SystemRoot 'SysNative\\WindowsPowerShell\\v1.0\\powershell.exe'",
  '    & $powerShell64 -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $PSCommandPath',
  '    exit $LASTEXITCODE',
  '}',
  '',
]

export interface EmbeddedRuleScript {
  // Letters, digits and _ only (settingNameFor), so it is safe as a file name and inside single quotes.
  key: string
  comment: string
  script: string
}

// One line of plain ASCII, because the file is written without a byte order mark.
function commentText(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, '?')
}

// Each script sits in a single-quoted here-string, so nothing in it is
// expanded; planPowerShellRule refuses a script with a line starting '@.
export function embeddedRuleScriptLines(variableName: string, scripts: EmbeddedRuleScript[]): string[] {
  const lines = [`$${variableName} = [ordered]@{}`]
  for (const { key, comment, script } of scripts) {
    lines.push(`# ${commentText(comment)}`)
    lines.push(`$${variableName}['${key}'] = @'`)
    lines.push(script.replace(/\r?\n$/, ''))
    lines.push("'@")
  }
  lines.push('')
  return lines
}

// Rule scripts call exit, which would end this whole script if run inline.
// Run from their own .ps1 file with &, exit only ends that file and sets
// $LASTEXITCODE. A thrown error lands in catch. All output is discarded so
// only this script's own result is printed.
export const RUN_RULE_SCRIPT_FUNCTION_LINES = [
  'function Invoke-RuleScript {',
  '    param([string]$Folder, [string]$Name, [string]$Script)',
  '    try {',
  "        $path = Join-Path $Folder ($Name + '.ps1')",
  '        [System.IO.File]::WriteAllText($path, $Script, (New-Object System.Text.UTF8Encoding $false))',
  '        $global:LASTEXITCODE = 0',
  '        & $path *> $null',
  '        return ($LASTEXITCODE -eq 0)',
  '    }',
  '    catch {',
  '        return $false',
  '    }',
  '}',
  '',
]

export const CREATE_WORK_FOLDER_LINE =
  "$workFolder = Join-Path ([System.IO.Path]::GetTempPath()) ('intune-compliance-toolkit-' + [System.Guid]::NewGuid().ToString())"

export const REMOVE_WORK_FOLDER_LINE = 'Remove-Item -LiteralPath $workFolder -Recurse -Force -ErrorAction SilentlyContinue'

// Text for a single-quoted PowerShell string: a single quote is written twice
// and anything outside printable ASCII becomes ?, since the file has no byte order mark.
export function powershellSingleQuoted(text: string): string {
  return `'${text.replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7e]/g, '?').replaceAll("'", "''")}'`
}
