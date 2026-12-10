// How one Windows rule becomes part of a generated PowerShell script: its
// check and fix scripts with organisation values written in.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goals 3, 7 and 11.

import type { ManifestSource, Rule } from '../types/library'
import { generatedCheckItem, settingNameFor } from './checkPlan'
import type { GenerateOutput } from './generate/platforms'
import { licenseNoticeFor } from './licenseNotice'
import { isPlainAscii, odvPlaceholder, odvPlaceholderNames, powershellValueText, substituteOdvs } from './odv'
import { groupTargets, outputLanguagesOf, type PlatformGroup } from './platformGroups'
import type { OdvValues } from './selectionEntry'

export interface PowerShellRulePlan {
  kind: 'powershell'
  id: string
  upstreamId: string
  title: string
  settingName: string
  checkScript: string
  fixScript: string | null
  odvValues: OdvValues
  // The check or fix names one of the group's system context markers, so run
  // as SYSTEM it reads or changes the SYSTEM account's own user settings.
  touchesUserSettings: boolean
  licenseNotice: string
}

export type PowerShellRulePlanResult = PowerShellRulePlan | { problem: string }

export const NO_CHECK_SCRIPT_PROBLEM = 'This rule has no check script in a supported language.'
export const NO_FIX_SCRIPT_PROBLEM = 'This rule has no fix script in a supported language.'
export const COMPARED_VALUE_PROBLEM = "This rule's check compares a value, which Windows generation doesn't support yet."
export const NON_ASCII_SCRIPT_PROBLEM = "This rule's script contains non-ASCII text, which Windows PowerShell 5.1 can misread."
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

function substitutePowerShellValues(script: string, rule: Rule, odvValues: OdvValues): string | { problem: string } {
  const valueTexts: Record<string, string> = {}
  for (const name of odvPlaceholderNames(script)) {
    const odv = rule.odvs.find((candidate) => candidate.name === name)
    if (!Object.hasOwn(odvValues, name) || odv === undefined) {
      return { problem: `This rule uses ${odvPlaceholder(name)} but defines no organization-defined value named ${name}.` }
    }
    const valueText = powershellValueText(odv, odvValues[name])
    if ('problem' in valueText) return valueText
    valueTexts[name] = valueText.text
  }
  return substituteOdvs(script, valueTexts)
}

export const SYSTEM_USER_SETTINGS_REASON = "Runs as SYSTEM, so it can't check or change the signed-in user's setting."
export const SYSTEM_USER_SETTINGS_NOTE = "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user settings, not the signed-in user's."

function touchesUserSettings(scripts: string[], group: PlatformGroup): boolean {
  const markers = group.systemContextMarkers.map((marker) => marker.toLowerCase())
  return scripts.some((script) => markers.some((marker) => script.toLowerCase().includes(marker)))
}

function preparedScript(rawScript: string, rule: Rule, odvValues: OdvValues): string | { problem: string } {
  if (!isPlainAscii(rawScript)) return { problem: NON_ASCII_SCRIPT_PROBLEM }
  const script = substitutePowerShellValues(rawScript, rule, odvValues)
  if (typeof script !== 'string') return script
  return HERE_STRING_TERMINATOR_LINE.test(script) ? { problem: HERE_STRING_TERMINATOR_PROBLEM } : script
}

export function planPowerShellRule(
  rule: Rule,
  group: PlatformGroup,
  output: GenerateOutput,
  odvValues: OdvValues,
  sources: readonly ManifestSource[],
): PowerShellRulePlanResult {
  const checkItem = generatedCheckItem(rule, group, output)
  if (checkItem !== null && (checkItem.default?.result != null || Object.keys(checkItem.by_version).length > 0)) {
    return { problem: COMPARED_VALUE_PROBLEM }
  }
  const rawCheckScript = checkItem?.default?.shell
  if (!rawCheckScript) return { problem: NO_CHECK_SCRIPT_PROBLEM }
  const rawFixScript = firstFixScript(rule, group, output)
  const fixScriptIsNeeded = output === 'remediation'
  if (rawFixScript === null && fixScriptIsNeeded) return { problem: NO_FIX_SCRIPT_PROBLEM }

  const checkScript = preparedScript(rawCheckScript, rule, odvValues)
  if (typeof checkScript !== 'string') return checkScript

  // Discovery never embeds the fix script, so a problem in it only blocks a remediation.
  let fixScript: string | null = null
  if (rawFixScript !== null) {
    const preparedFixScript = preparedScript(rawFixScript, rule, odvValues)
    if (typeof preparedFixScript === 'string') fixScript = preparedFixScript
    else if (fixScriptIsNeeded) return preparedFixScript
  }

  return {
    kind: 'powershell',
    id: rule.id,
    upstreamId: rule.source.upstream_rule_id,
    title: rule.title,
    settingName: settingNameFor(rule),
    checkScript,
    fixScript,
    odvValues,
    touchesUserSettings: touchesUserSettings(rawFixScript === null ? [checkScript] : [checkScript, rawFixScript], group),
    licenseNotice: licenseNoticeFor(rule.source.name, sources),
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
