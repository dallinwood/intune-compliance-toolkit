import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckItem, ManifestSource, Rule } from '../../types/library'
import type { GeneratableRule } from '../chunking'
import { createSelectionEntry } from '../selectionEntry'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions, inlineRule } from '../testRuleFixtures'
import { committedVocabularyIndex } from '../testVocabularyFixtures'
import type { GeneratorContext } from './registry'
import { windowsRemediationGenerator } from './windowsRemediation'

beforeEach(installCommittedPlatformGroups)

const windows = committedPlatformGroup('windows')

const manifestSource = {
  name: 'lockdown_cis_windows11',
  display_name: 'Example Windows Benchmark',
  license: { name: 'Example Licence 1.0', url: 'https://example.test/licence', rights_holder: 'Example Holder', modified: true },
} as ManifestSource
const LICENSE_NOTICE = 'Example Windows Benchmark: Example Holder, licensed under Example Licence 1.0 (https://example.test/licence), modified by intune-compliance-toolkit.'

function context(remediationPackaging: GeneratorContext['remediationPackaging'] = 'section'): GeneratorContext {
  return { platform: windows, coveredVersions: ['11'], vocabularyIndex: committedVocabularyIndex(), sources: [manifestSource], allVersionsRuleIds: new Set(), includeUserSettingRuleIds: new Set(), remediationPackaging }
}

function powershellCheck(shell: string): CheckItem {
  return { name: null, language: 'powershell', default: { shell, result: null, additional_info: null }, by_version: {} } as CheckItem
}

function windowsRule(upstreamId: string, overrides: Partial<Rule> = {}): Rule {
  const base = inlineRule({ upstreamId, section: '1', releaseTag: '3.0.3' })
  return {
    ...base,
    id: `lockdown_cis_windows11.${upstreamId}`,
    section_path: ['1', '1.1'],
    source: { ...base.source, name: 'lockdown_cis_windows11' },
    applicability: applicabilityOfVersions({ 'Windows 11': [] }),
    check: { Windows: [powershellCheck('exit 0')] },
    remediation: { Windows: { steps: [{ name: null, language: 'powershell', shell: 'exit 0', description: null }] } },
    ...overrides,
  } as Rule
}

function classified(rule: Rule) {
  const selection = { ...createSelectionEntry({ id: rule.id, path: 'unused' }), enabled: true }
  return windowsRemediationGenerator.classify(rule, selection, context())
}

describe('windowsRemediationGenerator', () => {
  it('plans a rule with a check and a fix', () => {
    expect(classified(windowsRule('1.1.1'))).toMatchObject({ kind: 'generatable', rule: { plan: { kind: 'powershell', fixScript: 'exit 0' } } })
  })

  it('does not plan a rule that has no fix script', () => {
    expect(classified(windowsRule('1.1.2', { remediation: undefined })).kind).not.toBe('generatable')
  })

  it('writes detect.ps1 and remediate.ps1 per package under remediations/, with a README', () => {
    const result = classified(windowsRule('1.1.1'))
    const rule = (result as { rule: GeneratableRule }).rule
    const files = windowsRemediationGenerator.buildFiles([rule], context())
    expect(files.map((file) => file.path)).toEqual([
      'remediations/Windows-lockdown_cis_windows11-3.0.3-1/detect.ps1',
      'remediations/Windows-lockdown_cis_windows11-3.0.3-1/remediate.ps1',
      'remediations/README.md',
    ])
    const readme = files[2].content
    expect(readme).toContain('Run this script using the logged-on credentials: No')
    expect(readme).toContain('Enforce script signature check: No')
    expect(readme).toContain('Run script in 64-bit PowerShell: Yes')
    expect(readme).toContain('This creates 1 package.')
    expect(readme).toContain('lockdown_cis_windows11.1.1.1')
  })

  it('credits the source in both scripts and the README', () => {
    const rule = (classified(windowsRule('1.1.1')) as { rule: GeneratableRule }).rule
    const files = windowsRemediationGenerator.buildFiles([rule], context())
    for (const file of files.slice(0, 2)) expect(file.content).toContain(`# Source licence: ${LICENSE_NOTICE}`)
    expect(files[2].content).toContain(`- Source licence: ${LICENSE_NOTICE}`)
  })

  it('writes one package per rule when asked', () => {
    const rules = ['1.1.1', '1.1.2'].map((upstreamId) => (classified(windowsRule(upstreamId)) as { rule: GeneratableRule }).rule)
    const folders = windowsRemediationGenerator
      .buildFiles(rules, context('rule'))
      .filter((file) => file.path.endsWith('detect.ps1'))
      .map((file) => file.path)
    expect(folders).toEqual([
      'remediations/Windows-lockdown_cis_windows11-3.0.3-1.1.1/detect.ps1',
      'remediations/Windows-lockdown_cis_windows11-3.0.3-1.1.2/detect.ps1',
    ])
  })
})
