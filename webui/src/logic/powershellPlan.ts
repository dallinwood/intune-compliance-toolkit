// How one Windows rule becomes part of a generated PowerShell script: its
// check and fix scripts with organisation values written in.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goals 3, 7 and 11.

import type { Rule } from '../types/library'
import { generatedCheckItem, settingNameFor } from './checkPlan'
import type { GenerateOutput } from './generate/platforms'
import { isPlainAscii, odvPlaceholder, odvPlaceholderNames, POWERSHELL_ASCII_PROBLEM, substituteOdvs } from './odv'
import { groupTargets, outputLanguagesOf, type PlatformGroup } from './platformGroups'
import type { OdvValues, OrgDefinedValue } from './selectionEntry'

export interface PowerShellRulePlan {
  kind: 'powershell'
  id: string
  title: string
  settingName: string
  checkScript: string
  fixScript: string | null
  odvValues: OdvValues
  // The check or fix names one of the group's system context markers, so run
  // as SYSTEM it reads or changes the SYSTEM account's own user settings.
  touchesUserSettings: boolean
}

export type PowerShellRulePlanResult = PowerShellRulePlan | { problem: string }

export const NO_CHECK_SCRIPT_PROBLEM = 'This rule has no check script in a supported language.'
export const NO_FIX_SCRIPT_PROBLEM = 'This rule has no fix script in a supported language.'
export const HERE_STRING_TERMINATOR_PROBLEM = "This rule's script can't be embedded (it contains a here-string terminator)."

// Generated scripts embed each rule script in a single-quoted here-string, which the first line starting with '@ ends.
const HERE_STRING_TERMINATOR_LINE = /^'@/m

function firstFixScript(rule: Rule, group: PlatformGroup, output: GenerateOutput): string | null {
  const languages = outputLanguagesOf(group, output)
  for (const target of groupTargets(group)) {
    const step = (rule.remediation?.[target]?.steps ?? []).find((candidate) => languages.has(candidate.language) && !!candidate.shell)
    if (step?.shell) return step.shell
  }
  return null
}

// CIS scripts put a number value bare and a string value inside single
// quotes, where a single quote is written twice.
function powershellValueText(value: OrgDefinedValue): string {
  return typeof value === 'number' ? String(value) : value.replaceAll("'", "''")
}

function substitutePowerShellValues(script: string, odvValues: OdvValues): string | { problem: string } {
  const valueTexts: Record<string, string> = {}
  for (const name of odvPlaceholderNames(script)) {
    if (!Object.hasOwn(odvValues, name)) {
      return { problem: `This rule uses ${odvPlaceholder(name)} but defines no organization-defined value named ${name}.` }
    }
    const valueText = powershellValueText(odvValues[name])
    if (!isPlainAscii(valueText)) return { problem: POWERSHELL_ASCII_PROBLEM }
    valueTexts[name] = valueText
  }
  return substituteOdvs(script, valueTexts)
}

export const SYSTEM_USER_SETTINGS_REASON = "Runs as SYSTEM, so it can't check or change the signed-in user's setting."
export const SYSTEM_USER_SETTINGS_NOTE = "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user settings, not the signed-in user's."

function touchesUserSettings(scripts: string[], group: PlatformGroup): boolean {
  const markers = group.systemContextMarkers.map((marker) => marker.toLowerCase())
  return scripts.some((script) => markers.some((marker) => script.toLowerCase().includes(marker)))
}

export function planPowerShellRule(
  rule: Rule,
  group: PlatformGroup,
  output: GenerateOutput,
  odvValues: OdvValues,
): PowerShellRulePlanResult {
  const rawCheckScript = generatedCheckItem(rule, group, output)?.default?.shell
  if (!rawCheckScript) return { problem: NO_CHECK_SCRIPT_PROBLEM }
  const rawFixScript = firstFixScript(rule, group, output)
  if (rawFixScript === null && output === 'remediation') return { problem: NO_FIX_SCRIPT_PROBLEM }

  const checkScript = substitutePowerShellValues(rawCheckScript, odvValues)
  if (typeof checkScript !== 'string') return checkScript
  const fixScript = rawFixScript === null ? null : substitutePowerShellValues(rawFixScript, odvValues)
  if (fixScript !== null && typeof fixScript !== 'string') return fixScript

  const scripts = fixScript === null ? [checkScript] : [checkScript, fixScript]
  if (scripts.some((script) => HERE_STRING_TERMINATOR_LINE.test(script))) return { problem: HERE_STRING_TERMINATOR_PROBLEM }

  return {
    kind: 'powershell',
    id: rule.id,
    title: rule.title,
    settingName: settingNameFor(rule),
    checkScript,
    fixScript,
    odvValues,
    touchesUserSettings: touchesUserSettings(scripts, group),
  }
}

// Everything runs as SYSTEM, so a rule on the signed-in user's settings is left out unless the user chose to include it.
export function withholdUserSettingRule(
  plan: PowerShellRulePlanResult,
  ruleId: string,
  includeUserSettingRuleIds: ReadonlySet<string>,
): PowerShellRulePlanResult {
  if ('problem' in plan || !plan.touchesUserSettings || includeUserSettingRuleIds.has(ruleId)) return plan
  return { problem: SYSTEM_USER_SETTINGS_REASON }
}
