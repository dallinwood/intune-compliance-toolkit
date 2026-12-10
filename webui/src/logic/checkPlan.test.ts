import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckResult, Odv, Rule, RuleCheck } from '../types/library'
import { NO_DEFAULT_CHECK_PROBLEM, NO_MACOS_VERSION_PROBLEM, generatedCheckItem, isNoVersionProblem, planRuleCheck, settingNameFor, type RuleCheckPlan } from './checkPlan'
import { applicabilityOfVersions, macosCheck } from './testRuleFixtures'
import { installCommittedPlatformGroups } from './testPlatformFixtures'

beforeEach(installCommittedPlatformGroups)

// Pinned on purpose: these tests describe the exact shape of rules as release_27.0 stored them (27.1 changed some).
const RULES_DIRECTORY = new URL('../../../baselines/mscp/releases/release_27.0/rules/', import.meta.url)
const COVERED_VERSIONS = ['27.0', '26.0', '15.0']

function realRule(upstreamId: string): Rule {
  return JSON.parse(readFileSync(new URL(`${upstreamId}.json`, RULES_DIRECTORY), 'utf8')) as Rule
}

function check(shell: string | null, result: CheckResult | null): RuleCheck {
  return { shell, result, additional_info: null }
}

function inlineRule(overrides: Partial<Rule> = {}): Rule {
  const upstreamId = (overrides.id ?? 'mscp.example_rule').replace(/^mscp\./, '')
  return {
    schema_version: 7,
    id: `mscp.${upstreamId}`,
    title: 'Example rule',
    discussion: 'First paragraph.\n\nSecond paragraph.',
    discussion_format: 'asciidoc',
    section_path: ['os'],
    source: {
      name: 'mscp',
      release_tag: 'release_27.0',
      commit_sha: 'abc',
      upstream_rule_id: upstreamId,
      upstream_path: `src/mscp/data/rules/os/${upstreamId}.yaml`,
      upstream_url: `https://example.test/${upstreamId}.yaml`,
      upstream_revision: null,
      upstream_updated: null,
      license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', rights_holder: 'NIST', modified: true },
    },
    assessment: { status: 'automated', manual_reason: null },
    architecture: null,
    applicability: applicabilityOfVersions({ 'macOS 15.0': [], 'macOS 26.0': [], 'macOS 27.0': [] }),
    tags: [],
    references: {},
    check: macosCheck(check('echo PASS', { type: 'string', value: 'PASS' })),
    odvs: [],
    remediation: null,
    ...overrides,
  }
}

function stringOdv(overrides: Partial<Odv> = {}): Odv {
  return {
    name: 'value',
    datatype: 'string',
    description: 'Example',
    validation: null,
    recommended: 'Recommended',
    by_benchmark: {},
    quoting: 'unquoted',
    ...overrides,
  }
}

function expectPlan(result: ReturnType<typeof planRuleCheck>): RuleCheckPlan {
  if ('problem' in result) throw new Error(`Expected a plan, got problem: ${result.problem}`)
  return result
}

function expectProblem(result: ReturnType<typeof planRuleCheck>): string {
  if (!('problem' in result)) throw new Error('Expected a problem, got a plan')
  return result.problem
}

describe('settingNameFor', () => {
  it('uses the upstream id with every character outside [A-Za-z0-9_] replaced by _', () => {
    expect(settingNameFor(inlineRule({ id: 'mscp.os_mfa_network_non-priv' }))).toBe('os_mfa_network_non_priv')
    expect(settingNameFor(realRule('os_mfa_network_non-priv'))).toBe('os_mfa_network_non_priv')
  })
})

describe('planRuleCheck with real committed rules', () => {
  it('reports os_gatekeeper_enable raw as the String "PASS"', () => {
    const rule = realRule('os_gatekeeper_enable')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan).toMatchObject({
      id: 'mscp.os_gatekeeper_enable',
      title: 'Enable Gatekeeper',
      settingName: 'os_gatekeeper_enable',
      architecture: null,
      reporting: 'raw',
      dataType: 'String',
      operand: 'PASS',
      newerThan: '27',
      odvValues: {},
      exportedOdvs: {},
    })
    expect(plan.branches).toEqual([
      { majors: ['15', '26', '27'], shell: rule.check!.macOS[0].default!.shell, expected: { type: 'string', value: 'PASS' } },
    ])
    expect(plan.newerBranch).toEqual({ shell: rule.check!.macOS[0].default!.shell, expected: { type: 'string', value: 'PASS' } })
  })

  it('reports os_tftpd_disable as boolean because its 15.0 override changes the result type', () => {
    const rule = realRule('os_tftpd_disable')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.reporting).toBe('boolean')
    expect(plan.dataType).toBe('Boolean')
    expect(plan.operand).toBe(true)
    expect(plan.branches).toEqual([
      { majors: ['15'], shell: rule.check!.macOS[0].by_version['15.0'].shell, expected: { type: 'integer', value: 1 } },
      { majors: ['26', '27'], shell: rule.check!.macOS[0].default!.shell, expected: { type: 'string', value: 'PASS' } },
    ])
    expect(plan.newerBranch).toEqual({ shell: rule.check!.macOS[0].default!.shell, expected: { type: 'string', value: 'PASS' } })
  })

  it('substitutes the ODV into the integer result of audit_configure_capacity_notify', () => {
    const rule = realRule('audit_configure_capacity_notify')

    const recommendedPlan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))
    expect(recommendedPlan).toMatchObject({ reporting: 'raw', dataType: 'Int64', operand: 25, odvValues: { value: 25 }, exportedOdvs: {} })
    expect(recommendedPlan.branches[0].expected).toEqual({ type: 'integer', value: 25 })

    const customPlan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { value: '40' }))
    expect(customPlan).toMatchObject({ dataType: 'Int64', operand: 40, odvValues: { value: 40 } })
  })

  it('refuses a system_settings_softwareupdate_current value that BSD date -v cannot use', () => {
    const rule = realRule('system_settings_softwareupdate_current')

    expect(expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {})).odvValues).toEqual({ value: '30d' })
    expect(expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { value: '7d' })).odvValues).toEqual({ value: '7d' })
    for (const unusable of ['30', 'abc']) {
      expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, { value: unusable }))).toMatch(
        /^The organization-defined value is invalid: Value must be a whole number followed by one unit letter/,
      )
    }
  })

  it('gives os_messages_app_disable_familycontrols no branch for 27 and a newer branch from 26', () => {
    const rule = realRule('os_messages_app_disable_familycontrols')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.newerThan).toBe('27')
    expect(plan.branches.flatMap((branch) => branch.majors)).toEqual(['15', '26'])
    expect(plan.newerBranch).toEqual({ shell: rule.check!.macOS[0].by_version['26.0'].shell, expected: { type: 'string', value: 'true' } })
  })

  it('exports a variable-mode ODV and leaves $ODV in the shell for os_policy_banner_ssh_configure', () => {
    const rule = realRule('os_policy_banner_ssh_configure')
    const banner = "Authorised use only.\nIt's monitored."
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { value: banner }))

    expect(plan.exportedOdvs).toEqual({ value: banner })
    expect(plan.branches[0].shell).toBe(rule.check!.macOS[0].default!.shell)
    expect(plan.branches[0].shell).toContain('$ODV_value')
  })

  it('text-replaces the ODV into the shell of a text-mode rule', () => {
    const rule = realRule('pwpolicy_minimum_length_enforce')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { value: 20 }))

    expect(plan.exportedOdvs).toEqual({})
    for (const branch of plan.branches) {
      expect(branch.shell).not.toContain('$ODV_')
      expect(branch.shell).toContain('20')
    }
  })

  it.each(['os_gatekeeper_rearm', 'os_firewall_log_enable'])('refuses %s, which mSCP maps to no macOS version', (upstreamId) => {
    expect(expectProblem(planRuleCheck(realRule(upstreamId), COVERED_VERSIONS, {}))).toBe(
      'mSCP does not map this rule to any macOS version.',
    )
  })

  it('base64-encodes system_settings_loginwindow_loginwindowtext_enable with the trailing newline osascript prints', () => {
    const rule = realRule('system_settings_loginwindow_loginwindowtext_enable')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    const encoded = Buffer.from('Center for Internet Security Test Message\n', 'utf8').toString('base64')
    expect(plan).toMatchObject({ reporting: 'raw', dataType: 'String', operand: encoded })
  })
})

describe('planRuleCheck with inline rules', () => {
  it('blocks a macOS rule with no listed version', () => {
    const rule = inlineRule({ applicability: [{ target: 'macOS', version: null, benchmarks: [] }] })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('mSCP does not map this rule to any macOS version.')
  })

  it('includes a no-version rule for all versions when asked', () => {
    const rule = realRule('os_firewall_log_enable')
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}, { assumeAllVersions: true }))
    const defaultCheck = rule.check!.macOS[0].default!

    expect(plan).toMatchObject({ reporting: 'raw', dataType: 'String', operand: 'true', assumesAllVersions: true })
    expect(plan.branches).toEqual([])
    expect(plan.newerThan).toBe('0')
    expect(plan.newerBranch).toEqual({ shell: defaultCheck.shell, expected: { type: 'string', value: 'true' } })
  })

  it('marks a plan built from listed versions as not assuming all versions, even when asked', () => {
    expect(expectPlan(planRuleCheck(inlineRule(), COVERED_VERSIONS, {})).assumesAllVersions).toBe(false)
    expect(expectPlan(planRuleCheck(inlineRule(), COVERED_VERSIONS, {}, { assumeAllVersions: true }))).toEqual(
      expectPlan(planRuleCheck(inlineRule(), COVERED_VERSIONS, {})),
    )
  })

  it('still refuses a no-version rule by default', () => {
    const rule = realRule('os_gatekeeper_rearm')
    const problem = expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(problem).toBe(NO_MACOS_VERSION_PROBLEM)
    expect(isNoVersionProblem(problem)).toBe(true)
    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}, { assumeAllVersions: false }))).toBe(NO_MACOS_VERSION_PROBLEM)
  })

  it('does not force other problems', () => {
    const noVersion: Partial<Rule> = { applicability: [{ target: 'macOS', version: null, benchmarks: [] }] }
    const manual = inlineRule({ ...noVersion, assessment: { status: 'manual', manual_reason: 'inherent' } })
    const missingValue = inlineRule({
      ...noVersion,
      odvs: [stringOdv({ recommended: null as unknown as string })],
      check: macosCheck(check('echo $ODV_value', { type: 'string', value: 'PASS' })),
    })
    const badInteger = inlineRule({ ...noVersion, check: macosCheck(check('echo 1', { type: 'integer', value: 'one' })) })
    const noDefault = inlineRule({ ...noVersion, check: macosCheck(null) })
    const noResult = inlineRule({ ...noVersion, check: macosCheck(check('echo PASS', null)) })
    const options = { assumeAllVersions: true }

    expect(expectProblem(planRuleCheck(manual, COVERED_VERSIONS, {}, options))).toBe('This rule is assessed manually.')
    expect(expectProblem(planRuleCheck(missingValue, COVERED_VERSIONS, {}, options))).toBe('This rule needs an organization-defined value.')
    expect(isNoVersionProblem(expectProblem(planRuleCheck(badInteger, COVERED_VERSIONS, {}, options)))).toBe(false)
    expect(expectProblem(planRuleCheck(noDefault, COVERED_VERSIONS, {}, options))).toBe(NO_DEFAULT_CHECK_PROBLEM)
    expect(expectProblem(planRuleCheck(noResult, COVERED_VERSIONS, {}, options))).toBe(NO_DEFAULT_CHECK_PROBLEM)
  })

  it('does not offer including for all versions a rule with no default check to run', () => {
    const noVersion: Partial<Rule> = { applicability: [{ target: 'macOS', version: null, benchmarks: [] }] }
    const noDefault = inlineRule({ ...noVersion, check: macosCheck(null) })
    const noResult = inlineRule({ ...noVersion, check: macosCheck(check('echo PASS', null)) })

    for (const rule of [noDefault, noResult]) {
      const problem = expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))
      expect(problem).toBe(NO_DEFAULT_CHECK_PROBLEM)
      expect(isNoVersionProblem(problem)).toBe(false)
    }
  })

  it('ignores entries for other targets', () => {
    const macOnly = inlineRule({ applicability: applicabilityOfVersions({ 'macOS 15.0': [] }) })
    const withWindows = inlineRule({ applicability: applicabilityOfVersions({ 'macOS 15.0': [], 'Windows 27.0': [] }) })

    expect(expectPlan(planRuleCheck(withWindows, COVERED_VERSIONS, {}))).toEqual(expectPlan(planRuleCheck(macOnly, COVERED_VERSIONS, {})))
  })

  it('base64-encodes the UTF-8 of a substituted $ODV result', () => {
    const rule = inlineRule({
      check: macosCheck(check('printf x | base64', { type: 'base64', value: '$ODV_value' })),
      odvs: [stringOdv()],
    })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { value: 'Café-1' }))

    expect(plan.branches[0].expected).toEqual({ type: 'base64', value: Buffer.from('Café-1\n', 'utf8').toString('base64') })
    expect(plan.operand).toBe(Buffer.from('Café-1\n', 'utf8').toString('base64'))
  })

  it('uses the recommended ODV when none is selected', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo $ODV_value', { type: 'string', value: '$ODV_value' })),
      odvs: [stringOdv()],
    })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.operand).toBe('Recommended')
    expect(plan.branches[0].shell).toBe('echo Recommended')
  })

  it('refuses a rule whose ODV is missing', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo $ODV_value', { type: 'string', value: '$ODV_value' })),
      odvs: [stringOdv({ recommended: null as unknown as string })],
    })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('This rule needs an organization-defined value.')
  })

  it('refuses an invalid stored ODV instead of falling back to the recommended one', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo $ODV_value', { type: 'string', value: '$ODV_value' })),
      odvs: [stringOdv()],
    })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, { value: '$(reboot)' }))).toBe(
      'The organization-defined value is invalid: Value must not contain "$(".',
    )
  })

  it('refuses a number ODV beyond the safe integer range', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo 1', { type: 'integer', value: '$ODV_value' })),
      odvs: [stringOdv({ datatype: 'number', recommended: 5 })],
    })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, { value: '99999999999999999999' }))).toMatch(/^The organization-defined value is invalid: /)
  })

  it('refuses a manual rule', () => {
    const rule = inlineRule({ assessment: { status: 'manual', manual_reason: 'manual' } })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('This rule is assessed manually.')
  })

  it('refuses a rule whose listed version resolves to no check', () => {
    const rule = inlineRule({ check: macosCheck(null, { '15.0': check('echo PASS', { type: 'string', value: 'PASS' }) }) })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('mSCP has no check for macOS 26.0.')
  })

  it('treats a rule whose checks are all for other targets as having no macOS check', () => {
    const windowsCheck = { name: null, language: 'powershell' as const, default: check('Get-Thing', { type: 'string', value: 'ok' }), by_version: {} }
    const rule = inlineRule({ check: { Windows: [windowsCheck] } })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('mSCP has no check for macOS 15.0.')
  })

  it('plans only the macOS check when the rule also has a check for another target', () => {
    const windowsCheck = { name: null, language: 'powershell' as const, default: check('Write-Output $ODV_value', { type: 'string', value: '$ODV_value' }), by_version: {} }
    const rule = inlineRule({ check: { ...macosCheck(check('echo PASS', { type: 'string', value: 'PASS' })), Windows: [windowsCheck] } })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.branches).toEqual([{ majors: ['15', '26', '27'], shell: 'echo PASS', expected: { type: 'string', value: 'PASS' } }])
  })

  it('never plans an instructions check', () => {
    const instructionsCheck = {
      name: null,
      language: 'instructions' as const,
      default: { shell: null, result: null, additional_info: 'Inspect the setting by hand.' },
      by_version: {},
    }
    const rule = inlineRule({ check: { macOS: [instructionsCheck] } })

    expect(generatedCheckItem(rule)).toBeNull()
    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('mSCP has no check for macOS 15.0.')
  })

  it('plans the first item in a supported shell, skipping instructions and other languages before it', () => {
    const instructionsItem = { name: 'Look', language: 'instructions' as const, default: { shell: null, result: null, additional_info: 'Look.' }, by_version: {} }
    const pythonItem = { name: 'Py', language: 'python' as const, default: check('print(1)', { type: 'string', value: '1' }), by_version: {} }
    const zshItem = { name: 'Zsh', language: 'zsh' as const, default: check('echo ZSH', { type: 'string', value: 'ZSH' }), by_version: {} }
    const laterBashItem = { name: 'Bash', language: 'bash' as const, default: check('echo LATER', { type: 'string', value: 'LATER' }), by_version: {} }
    const rule = inlineRule({ check: { macOS: [instructionsItem, pythonItem, zshItem, laterBashItem] } })

    expect(generatedCheckItem(rule)).toBe(zshItem)
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))
    expect(plan.branches[0].shell).toBe('echo ZSH')
  })

  it('refuses a rule whose listed version resolves to a check with a null result', () => {
    const rule = inlineRule({ check: macosCheck(check('echo PASS', null)) })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe('mSCP gives no expected result for macOS 15.0.')
  })

  it('refuses a placeholder in a rule that defines no ODV of that name', () => {
    const rule = inlineRule({ check: macosCheck(check('echo $ODV_value', { type: 'string', value: 'PASS' })) })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe(
      'This rule uses $ODV_value but defines no organization-defined value named value.',
    )
  })

  it('carries the rule architecture', () => {
    const plan = expectPlan(planRuleCheck(inlineRule({ architecture: 'arm64' }), COVERED_VERSIONS, {}))

    expect(plan.architecture).toBe('arm64')
  })

  it('takes newerThan from the covered versions, not the rule, and the newer branch from the rule\'s highest version', () => {
    const rule = inlineRule({
      applicability: applicabilityOfVersions({ 'macOS 15.0': [] }),
      check: macosCheck(check('echo PASS', { type: 'string', value: 'PASS' })),
    })
    const plan = expectPlan(planRuleCheck(rule, ['9.0', '26.0', '15.0'], {}))

    expect(plan.newerThan).toBe('26')
    expect(plan.branches).toEqual([{ majors: ['15'], shell: 'echo PASS', expected: { type: 'string', value: 'PASS' } }])
    expect(plan.newerBranch).toEqual({ shell: 'echo PASS', expected: { type: 'string', value: 'PASS' } })
  })

  it('reports boolean when only the expected value differs between versions', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo 1', { type: 'integer', value: 1 }), { '15.0': check('echo 1', { type: 'integer', value: 0 }) }),
    })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.reporting).toBe('boolean')
  })
})

describe('planRuleCheck with several ODVs', () => {
  const lengthOdv = stringOdv({ name: 'length', datatype: 'number', recommended: 8 })
  const prefixedOdv = stringOdv({ name: 'length_max', datatype: 'number', recommended: 64 })

  it('replaces each placeholder with its own value, whole names only', () => {
    const rule = inlineRule({
      check: macosCheck(check('test $ODV_length -le $ODV_length_max', { type: 'string', value: '$ODV_length-$ODV_length_max' })),
      odvs: [lengthOdv, prefixedOdv],
    })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, { length: 12 }))

    expect(plan.odvValues).toEqual({ length: 12, length_max: 64 })
    expect(plan.branches[0].shell).toBe('test 12 -le 64')
    expect(plan.operand).toBe('12-64')
  })

  it('names the ODV in the problem when a rule has several', () => {
    const rule = inlineRule({
      check: macosCheck(check('test $ODV_length -le $ODV_length_max', { type: 'string', value: 'PASS' })),
      odvs: [lengthOdv, prefixedOdv],
    })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, { length_max: 'x' }))).toBe(
      'The organization-defined value "length_max" is invalid: Value must be a whole number.',
    )
  })

  it('refuses a placeholder naming an ODV the rule does not declare', () => {
    const rule = inlineRule({ check: macosCheck(check('echo $ODV_other', { type: 'string', value: 'PASS' })), odvs: [lengthOdv] })

    expect(expectProblem(planRuleCheck(rule, COVERED_VERSIONS, {}))).toBe(
      'This rule uses $ODV_other but defines no organization-defined value named other.',
    )
  })

  it('does not put an ODV that is not in the shell into the exports', () => {
    const rule = inlineRule({
      check: macosCheck(check('echo $ODV_length', { type: 'string', value: 'PASS' })),
      odvs: [lengthOdv, prefixedOdv],
    })
    const plan = expectPlan(planRuleCheck(rule, COVERED_VERSIONS, {}))

    expect(plan.exportedOdvs).toEqual({})
    expect(plan.odvValues).toEqual({ length: 8, length_max: 64 })
  })
})

describe('generatedCheckItem and the display-only languages', () => {
  it.each(['registry', 'ansible', 'goss'] as const)('never picks a %s item, even on macOS and before a bash item', (language) => {
    const displayOnlyItem = { name: null, language, default: check('echo x', null), by_version: {} }
    const bashItem = { name: 'Bash', language: 'bash' as const, default: check('echo y', { type: 'string', value: 'y' }), by_version: {} }

    expect(generatedCheckItem(inlineRule({ check: { macOS: [displayOnlyItem] } }))).toBeNull()
    expect(generatedCheckItem(inlineRule({ check: { macOS: [displayOnlyItem, bashItem] } }))).toBe(bashItem)
  })
})
