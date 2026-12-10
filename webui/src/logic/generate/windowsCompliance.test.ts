import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckItem, ManifestSource, Rule } from '../../types/library'
import type { GeneratableRule } from '../chunking'
import { createSelectionEntry } from '../selectionEntry'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions, inlineRule, numberOdv } from '../testRuleFixtures'
import { committedVocabularyIndex } from '../testVocabularyFixtures'
import type { GeneratorContext } from './registry'
import { windowsComplianceGenerator } from './windowsCompliance'

beforeEach(installCommittedPlatformGroups)

const vocabularyIndex = committedVocabularyIndex()
const windows = committedPlatformGroup('windows')

const manifestSource = {
  name: 'lockdown_cis_windows11',
  display_name: 'Example Windows Benchmark',
  license: { name: 'Example Licence 1.0', url: 'https://example.test/licence', rights_holder: 'Example Holder', modified: true },
} as ManifestSource
const LICENSE_NOTICE = 'Example Windows Benchmark: Example Holder, licensed under Example Licence 1.0 (https://example.test/licence), modified by intune-compliance-toolkit.'

function context(): GeneratorContext {
  return {
    platform: windows,
    coveredVersions: ['11'],
    vocabularyIndex,
    sources: [manifestSource],
    allVersionsRuleIds: new Set(),
    includeUserSettingRuleIds: new Set(),
    remediationPackaging: 'section',
  }
}

function powershellCheck(shell: string): CheckItem {
  return { name: null, language: 'powershell', default: { shell, result: null, additional_info: null }, by_version: {} } as CheckItem
}

function windowsRule(upstreamId: string, sectionPath: string[], overrides: Partial<Rule> = {}): Rule {
  const base = inlineRule({ upstreamId, section: sectionPath[0], releaseTag: '3.0.3' })
  return {
    ...base,
    id: `lockdown_cis_windows11.${upstreamId}`,
    section_path: sectionPath,
    source: { ...base.source, name: 'lockdown_cis_windows11' },
    applicability: applicabilityOfVersions({ 'Windows 11': [] }),
    check: { Windows: [powershellCheck('exit 0')] },
    ...overrides,
  }
}

function generatable(rule: Rule, odvValues = {}): GeneratableRule {
  const selection = { ...createSelectionEntry({ id: rule.id, path: 'unused' }), enabled: true, odvValues }
  const result = windowsComplianceGenerator.classify(rule, selection, context())
  if (result.kind !== 'generatable') throw new Error(`Expected generatable, got ${JSON.stringify(result)}`)
  return result.rule
}

describe('windowsComplianceGenerator', () => {
  it('classifies a Windows rule into a PowerShell plan with its value written in', () => {
    const rule = windowsRule('1.1.1', ['1', '1.1'], {
      odvs: [numberOdv({ name: 'max_passwords_saved', recommended: 24 })],
      check: { Windows: [powershellCheck('if ($current -ne $ODV_max_passwords_saved) { exit 1 }')] },
    })
    const result = generatable(rule, { max_passwords_saved: 12 })
    expect(result.plan).toMatchObject({ kind: 'powershell', settingName: '1_1_1', checkScript: 'if ($current -ne 12) { exit 1 }' })
    expect(result.ruleEntry).toMatchObject({ SettingName: '1_1_1', Operator: 'IsEquals', DataType: 'Boolean', Operand: true })
  })

  it('blocks a non-ASCII value at the values step', () => {
    const rule = windowsRule('2.3.7.6', ['2', '2.3'], {
      odvs: [numberOdv({ name: 'caption', datatype: 'string', validation: null, recommended: 'Notice', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($current -ne '$ODV_caption') { exit 1 }")] },
    })
    const selection = { ...createSelectionEntry({ id: rule.id, path: 'unused' }), enabled: true, odvValues: { caption: 'Café' } }
    expect(windowsComplianceGenerator.classify(rule, selection, context())).toMatchObject({
      kind: 'blocked',
      entry: { reason: 'Organization value is invalid: Windows scripts need plain ASCII text in organisation values.' },
    })
  })

  it('accepts a backslash path value', () => {
    const rule = windowsRule('9.1.4', ['9', '9.1'], {
      odvs: [numberOdv({ name: 'log_path', datatype: 'string', validation: null, recommended: '%SystemRoot%\\System32\\logfiles\\firewall\\domainfw.log', quoting: 'single' })],
      check: { Windows: [powershellCheck("if ($current -ne '$ODV_log_path') { exit 1 }")] },
    })
    expect(generatable(rule).plan).toMatchObject({ checkScript: "if ($current -ne '%SystemRoot%\\System32\\logfiles\\firewall\\domainfw.log') { exit 1 }" })
  })

  it('writes a discovery script, rules JSON and README per policy under compliance/', () => {
    const files = windowsComplianceGenerator.buildFiles([generatable(windowsRule('1.1.1', ['1', '1.1'])), generatable(windowsRule('1.1.2', ['1', '1.1']))], context())
    expect(files.map((file) => file.path)).toEqual([
      'compliance/Windows-lockdown_cis_windows11-3.0.3-1-discovery.ps1',
      'compliance/Windows-lockdown_cis_windows11-3.0.3-1-rules.json',
      'compliance/README.md',
    ])
    expect(files[0].content).toContain("$ruleScripts['1_1_2'] = @'")
    expect(JSON.parse(files[1].content).Rules.map((entry: { SettingName: string }) => entry.SettingName)).toEqual(['1_1_1', '1_1_2'])
    const readme = files[2].content
    expect(readme).toContain('## Windows-lockdown_cis_windows11-3.0.3-1')
    expect(readme).toContain('Run this script using the logged on credentials: No')
    expect(readme).toContain('Enforce script signature check: No')
    expect(readme).toContain('Run script in 64 bit PowerShell Host: Yes')
  })

  it('credits the source in the discovery script header and the README', () => {
    const files = windowsComplianceGenerator.buildFiles([generatable(windowsRule('1.1.1', ['1', '1.1']))], context())
    expect(files[0].content).toContain(`# Source licence: ${LICENSE_NOTICE}`)
    expect(files[2].content).toContain(`- Source licence: ${LICENSE_NOTICE}`)
  })

  it('names the range of a split policy in its README description', () => {
    const rules = Array.from({ length: 100 }, (_, index) => generatable(windowsRule(`18.${index + 1}`, ['18', `18.${index + 1}`])))
    const files = windowsComplianceGenerator.buildFiles(rules, context())
    const readme = files.find((file) => file.path === 'compliance/README.md')?.content ?? ''
    expect(readme).toContain('Section 18, part 1 of 2: rules 18.1 to 18.95')
    expect(readme).toContain('Section 18, part 2 of 2: rules 18.96 to 18.100')
    expect(files.map((file) => file.path)).toContain('compliance/Windows-lockdown_cis_windows11-3.0.3-18-part2-18.96-to-18.100-discovery.ps1')
  })
})
