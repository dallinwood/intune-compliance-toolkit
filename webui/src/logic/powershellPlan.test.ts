import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckItem, ManifestSource, Rule } from '../types/library'
import { validateOdvValue, POWERSHELL_UNQUOTED_PROBLEM } from './odv'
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
    const plan = expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, []))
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
    expect(expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, [])).fixScript).toBeNull()
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'remediation', {}, []))).toBe('This rule has no fix script in a supported language.')
  })

  it('substitutes a number value bare and a string value with single quotes doubled', () => {
    const rule = windowsRule({
      odvs: [numberOdv({ name: 'count' }), numberOdv({ name: 'owner', datatype: 'string', validation: null, recommended: 'x', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($current -ne $ODV_count -or $name -ne '$ODV_owner') { exit 1 }")] },
    })
    const plan = expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', { count: 24, owner: "O'Brien" }, []))
    expect(plan.checkScript).toBe("if ($current -ne 24 -or $name -ne 'O''Brien') { exit 1 }")
    expect(plan.odvValues).toEqual({ count: 24, owner: "O'Brien" })
  })

  it('reports a non-ASCII value as a problem', () => {
    const rule = windowsRule({
      odvs: [numberOdv({ name: 'caption', datatype: 'string', validation: null, recommended: 'x', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($caption -ne '$ODV_caption') { exit 1 }")] },
    })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', { caption: 'Café' }, []))).toBe(
      'Windows scripts need plain ASCII text in organisation values.',
    )
  })

  it('marks a script that touches the signed-in user settings, ignoring case', () => {
    const touching = windowsRule({ check: { Windows: [powershellCheck("Get-ItemProperty 'hkcu:\\Software\\Policies'")] } })
    expect(expectPlan(planPowerShellRule(touching, WINDOWS(), 'compliance', {}, [])).touchesUserSettings).toBe(true)
    const touchingInFix = windowsRule({
      remediation: {
        Windows: { payloads: [], steps: [{ name: null, language: 'powershell', shell: "Set-ItemProperty 'HKCU:\\Software\\X'", additional_info: null, versions: null }] },
      },
    })
    expect(expectPlan(planPowerShellRule(touchingInFix, WINDOWS(), 'compliance', {}, [])).touchesUserSettings).toBe(true)
  })

  it('refuses a script with a line that would end its here-string', () => {
    const rule = windowsRule({ check: { Windows: [powershellCheck("$text = @'\nhello\n'@\nexit 0")] } })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, []))).toBe(
      "This rule's script can't be embedded (it contains a here-string terminator).",
    )
  })

  it('refuses a rule with no powershell check', () => {
    const rule = windowsRule({ check: { Windows: [powershellCheck('goss stuff', 'goss')] } })
    expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, []))).toBe('This rule has no check script in a supported language.')
  })

  describe('organisation values by quoting', () => {
    function ruleWithQuoting(quoting: 'single' | 'double' | 'unquoted', placeholderText: string): Rule {
      return windowsRule({
        odvs: [numberOdv({ name: 'value', datatype: 'string', validation: null, recommended: 'x', quoting })],
        check: { Windows: [powershellCheck(placeholderText)] },
      })
    }
    const planCheckScript = (rule: Rule, value: string | number) =>
      expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', { value }, [])).checkScript

    it('doubles single quotes in a single-quoted value', () => {
      expect(planCheckScript(ruleWithQuoting('single', "$name -ne '$ODV_value'"), "it's $(x)")).toBe("$name -ne 'it''s $(x)'")
    })

    it('escapes backtick, double quote and dollar in a double-quoted value', () => {
      expect(planCheckScript(ruleWithQuoting('double', '$path -ne "$ODV_value"'), 'C:\\$Recycle `x` "y"')).toBe(
        '$path -ne "C:\\`$Recycle ``x`` `"y`""',
      )
    })

    it('accepts only a whole number for an unquoted value', () => {
      const rule = ruleWithQuoting('unquoted', '$count -ne $ODV_value')
      expect(planCheckScript(rule, 15)).toBe('$count -ne 15')
      expect(expectProblem(planPowerShellRule(rule, WINDOWS(), 'compliance', { value: '1; Remove-Item x' }, []))).toBe(
        'Value must be a whole number, because the script uses it without quotes.',
      )
    })

    it('checks the same rules in the Set values validation', () => {
      const unquotedOdv = numberOdv({ name: 'value', datatype: 'string', validation: null, recommended: 'x', quoting: 'unquoted' })
      expect(validateOdvValue(unquotedOdv, 'two words', 'powershell', 'any.rule')).toBe(POWERSHELL_UNQUOTED_PROBLEM)
      expect(validateOdvValue({ ...unquotedOdv, quoting: 'single' }, "it's", 'powershell', 'any.rule')).toBeNull()
    })
  })

  it('refuses a check that compares a value', () => {
    const comparing = { name: null, language: 'powershell', default: { shell: 'Write-Output 1', result: { type: 'integer', value: 1 }, additional_info: null }, by_version: {} } as CheckItem
    const byVersion = { name: null, language: 'powershell', default: { shell: 'exit 0', result: null, additional_info: null }, by_version: { '11': { shell: 'exit 1', result: null, additional_info: null } } } as unknown as CheckItem
    for (const check of [comparing, byVersion]) {
      expect(expectProblem(planPowerShellRule(windowsRule({ check: { Windows: [check] } }), WINDOWS(), 'compliance', {}, []))).toBe(
        "This rule's check compares a value, which Windows generation doesn't support yet.",
      )
    }
  })

  it('refuses non-ASCII check text, and non-ASCII fix text for remediation only', () => {
    const problem = "This rule's script contains non-ASCII text, which Windows PowerShell 5.1 can misread."
    const nonAsciiCheck = windowsRule({ check: { Windows: [powershellCheck("if ($x -ne 'Café') { exit 1 }")] } })
    expect(expectProblem(planPowerShellRule(nonAsciiCheck, WINDOWS(), 'compliance', {}, []))).toBe(problem)
    const nonAsciiFix = windowsRule({
      remediation: { Windows: { payloads: [], steps: [{ name: null, language: 'powershell', shell: "Set-X 'Café'", additional_info: null, versions: null }] } },
    })
    expect(expectProblem(planPowerShellRule(nonAsciiFix, WINDOWS(), 'remediation', {}, []))).toBe(problem)
    const compliancePlan = expectPlan(planPowerShellRule(nonAsciiFix, WINDOWS(), 'compliance', {}, []))
    expect(compliancePlan.fixScript).toBeNull()
  })

  it('does not let a fix-script problem block compliance, but still sees markers in it', () => {
    const fixWithProblems = windowsRule({
      remediation: {
        Windows: {
          payloads: [],
          steps: [{ name: null, language: 'powershell', shell: "Set-ItemProperty 'HKCU:\\X' $ODV_missing\n'@\n", additional_info: null, versions: null }],
        },
      },
    })
    const compliancePlan = expectPlan(planPowerShellRule(fixWithProblems, WINDOWS(), 'compliance', {}, []))
    expect(compliancePlan.touchesUserSettings).toBe(true)
    expect(expectProblem(planPowerShellRule(fixWithProblems, WINDOWS(), 'remediation', {}, []))).toContain('$ODV_missing')
  })

  it('builds the licence notice from the manifest source named by the rule', () => {
    const rule = windowsRule()
    const source = {
      name: rule.source.name,
      display_name: 'Example Benchmark',
      license: { name: 'Example Licence 1.0', url: 'https://example.test/licence', rights_holder: 'Example Holder', modified: true },
    } as ManifestSource
    expect(expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, [source])).licenseNotice).toBe(
      'Example Benchmark: Example Holder, licensed under Example Licence 1.0 (https://example.test/licence), modified by intune-compliance-toolkit.',
    )
    expect(expectPlan(planPowerShellRule(rule, WINDOWS(), 'compliance', {}, [])).licenseNotice).toContain('licence details are not recorded')
  })
})
