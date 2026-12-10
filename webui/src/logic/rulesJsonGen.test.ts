import { describe, expect, it } from 'vitest'
import type { Rule } from '../types/library'
import type { RuleCheckPlan } from './checkPlan'
import type { PowerShellRulePlan } from './powershellPlan'
import { buildRuleEntry } from './rulesJsonGen'

const RULE = {
  id: 'mscp.pwpolicy_minimum_length_enforce',
  title: 'Require a Minimum Password Length of $ODV_value Characters',
  discussion: 'The macOS _MUST_ be configured to require a minimum of $ODV_value characters.\n\nSecond paragraph about $ODV_value.',
  source: { upstream_url: 'https://github.com/usnistgov/macos_security/blob/abc/rules/pwpolicy/pwpolicy_minimum_length_enforce.yaml' },
} as unknown as Rule

function plan(overrides: Partial<RuleCheckPlan> = {}): RuleCheckPlan {
  return {
    kind: 'shell',
    id: RULE.id,
    title: RULE.title,
    settingName: 'pwpolicy_minimum_length_enforce',
    architecture: null,
    reporting: 'raw',
    dataType: 'String',
    operand: 'true',
    branches: [],
    newerThan: '27',
    newerBranch: null,
    odvValues: { value: 15 },
    exportedOdvs: {},
    assumesAllVersions: false,
    ...overrides,
  }
}

describe('buildRuleEntry', () => {
  it('builds an IsEquals entry from the plan with the ODV shown in the title and first discussion paragraph', () => {
    expect(buildRuleEntry(plan(), RULE)).toEqual({
      SettingName: 'pwpolicy_minimum_length_enforce',
      Operator: 'IsEquals',
      DataType: 'String',
      Operand: 'true',
      MoreInfoUrl: 'https://github.com/usnistgov/macos_security/blob/abc/rules/pwpolicy/pwpolicy_minimum_length_enforce.yaml',
      RemediationStrings: [
        {
          Language: 'en_US',
          Title: 'Require a Minimum Password Length of 15 Characters',
          Description: 'The macOS _MUST_ be configured to require a minimum of 15 characters.',
        },
      ],
    })
  })

  it('carries Int64 and Boolean operands unchanged', () => {
    expect(buildRuleEntry(plan({ dataType: 'Int64', operand: 25 }), RULE)).toMatchObject({ DataType: 'Int64', Operand: 25 })
    expect(buildRuleEntry(plan({ reporting: 'boolean', dataType: 'Boolean', operand: true }), RULE)).toMatchObject({
      DataType: 'Boolean',
      Operand: true,
    })
  })

  it('reports a PowerShell plan as a Boolean that must be true', () => {
    const powershellPlan: PowerShellRulePlan = {
      kind: 'powershell',
      id: RULE.id,
      upstreamId: '1.1.1',
      title: RULE.title,
      settingName: '1_1_1',
      checkScript: 'exit 0',
      fixScript: null,
      odvValues: { value: 15 },
      touchesUserSettings: false,
      licenseNotice: 'Fake Source: notice.',
    }
    expect(buildRuleEntry(powershellPlan, RULE)).toMatchObject({
      SettingName: '1_1_1',
      Operator: 'IsEquals',
      DataType: 'Boolean',
      Operand: true,
      RemediationStrings: [{ Title: 'Require a Minimum Password Length of 15 Characters', Description: 'The macOS _MUST_ be configured to require a minimum of 15 characters.' }],
    })
  })

  it('shows a [value] placeholder when the plan has no ODV value', () => {
    const entry = buildRuleEntry(plan({ odvValues: {} }), RULE)

    expect(entry.RemediationStrings[0].Title).toBe('Require a Minimum Password Length of [value] Characters')
  })
})
