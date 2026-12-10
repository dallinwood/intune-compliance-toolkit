import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckItem, Rule } from '../types/library'
import { planPowerShellRule, type PowerShellRulePlan } from './powershellPlan'
import { committedPlatformGroup, installCommittedPlatformGroups } from './testPlatformFixtures'
import { applicabilityOfVersions, inlineRule, numberOdv } from './testRuleFixtures'

beforeEach(installCommittedPlatformGroups)

const WINDOWS = () => committedPlatformGroup('windows')

function powershellCheck(shell: string, language = 'powershell'): CheckItem {
  return { name: null, language, default: { shell, result: null, additional_info: null }, by_version: {} } as CheckItem
}

function windowsRule(overrides: Partial<Rule> = {}): Rule {
  return inlineRule({
    upstreamId: '1.1.1',
    section: '1',
    overrides: {
      applicability: applicabilityOfVersions({ 'Windows 11': [] }),
      check: { Windows: [powershellCheck('exit 0')] },
      remediation: {
        Windows: {
          payloads: [],
          steps: [{ name: null, language: 'powershell', shell: 'Set-Thing; exit 0', additional_info: null, versions: null }],
        },
      },
      ...overrides,
    },
  })
}

function expectPlan(result: ReturnType<typeof planPowerShellRule>): PowerShellRulePlan {
  if ('problem' in result) throw new Error(`Expected a plan, got problem: ${result.problem}`)
  return result
}

function expectProblem(result: ReturnType<typeof planPowerShellRule>): string {
  if (!('problem' in result)) throw new Error('Expected a problem, got a plan')
  return result.problem
}

describe('planPowerShellRule', () => {
  it('picks the first powershell check item and the first powershell fix step', () => {
    const rule = windowsRule({
      check: { Windows: [powershellCheck('goss stuff', 'goss'), powershellCheck('exit 1'), powershellCheck('exit 0')] },
    })
    const plan = expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {}))
    expect(plan).toMatchObject({
      kind: 'powershell',
      id: rule.id,
      title: rule.title,
      settingName: '1_1_1',
      checkScript: 'exit 1',
      fixScript: 'Set-Thing; exit 0',
      touchesUserSettings: false,
    })
  })

  it('needs a fix script only for remediation', () => {
    const rule = windowsRule({ remediation: null })
    expect(expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {})).fixScript).toBeNull()
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'remediation', {}))).toBe('This rule has no fix script in a supported language.')
  })

  it('substitutes a number value bare and a string value with single quotes doubled', () => {
    const rule = windowsRule({
      odvs: [numberOdv({ name: 'count' }), numberOdv({ name: 'owner', datatype: 'string', validation: null, recommended: 'x', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($current -ne $ODV_count -or $name -ne '$ODV_owner') { exit 1 }")] },
    })
    const plan = expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', { count: 24, owner: "O'Brien" }))
    expect(plan.checkScript).toBe("if ($current -ne 24 -or $name -ne 'O''Brien') { exit 1 }")
    expect(plan.odvValues).toEqual({ count: 24, owner: "O'Brien" })
  })

  it('reports a non-ASCII value as a problem', () => {
    const rule = windowsRule({
      odvs: [numberOdv({ name: 'caption', datatype: 'string', validation: null, recommended: 'x', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($caption -ne '$ODV_caption') { exit 1 }")] },
    })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', { caption: 'Café' }))).toBe(
      'Windows scripts need plain ASCII text in organisation values.',
    )
  })

  it('marks a script that touches the signed-in user settings, ignoring case', () => {
    const touching = windowsRule({ check: { Windows: [powershellCheck("Get-ItemProperty 'hkcu:\\Software\\Policies'")] } })
    expect(expectPlan(planPowerShellRule(touching, WINDOWS(), 'compliance', {})).touchesUserSettings).toBe(true)
    const touchingInFix = windowsRule({
      remediation: {
        Windows: { payloads: [], steps: [{ name: null, language: 'powershell', shell: "Set-ItemProperty 'HKCU:\\Software\\X'", additional_info: null, versions: null }] },
      },
    })
    expect(expectPlan(planPowerShellRule(touchingInFix, WINDOWS(), 'compliance', {})).touchesUserSettings).toBe(true)
  })

  it('refuses a script with a line that would end its here-string', () => {
    const rule = windowsRule({ check: { Windows: [powershellCheck("$text = @'\nhello\n'@\nexit 0")] } })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', {}))).toBe(
      "This rule's script can't be embedded (it contains a here-string terminator).",
    )
  })

  it('refuses a rule with no powershell check', () => {
    const rule = windowsRule({ check: { Windows: [powershellCheck('goss stuff', 'goss')] } })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', {}))).toBe('This rule has no check script in a supported language.')
  })
})
