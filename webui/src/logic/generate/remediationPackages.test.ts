import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneratableRule } from '../chunking'
import type { PowerShellRulePlan } from '../powershellPlan'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { committedVocabularyIndex } from '../testVocabularyFixtures'
import { countRemediationPackages, remediationPackages } from './remediationPackages'

beforeEach(installCommittedPlatformGroups)

const vocabularyIndex = committedVocabularyIndex()
const windows = committedPlatformGroup('windows')

function fakeRule(upstreamId: string, sectionPath: string[]): GeneratableRule {
  const settingName = upstreamId.replace(/[^A-Za-z0-9]/g, '_')
  const plan: PowerShellRulePlan = {
    kind: 'powershell',
    id: `lockdown_cis_windows11.${upstreamId}`,
    upstreamId,
    title: `Rule ${upstreamId}`,
    settingName,
    checkScript: 'exit 0',
    fixScript: 'exit 0',
    odvValues: {},
    touchesUserSettings: false,
    licenseNotice: 'Fake Source: Fake Holder, licensed under Fake Licence (https://example.test/licence), modified by intune-compliance-toolkit.',
  }
  return {
    id: plan.id,
    title: plan.title,
    section: sectionPath[0],
    sectionPath,
    upstreamId,
    sourceName: 'lockdown_cis_windows11',
    releaseTag: '3.0.3',
    plan,
    ruleEntry: { SettingName: settingName, Operator: 'IsEquals', DataType: 'Boolean', Operand: true } as unknown as GeneratableRule['ruleEntry'],
  }
}

function section18Rules(): GeneratableRule[] {
  const rules: GeneratableRule[] = []
  for (let subsection = 1; subsection <= 40; subsection += 1) {
    const ruleCount = subsection <= 37 ? 8 : 7
    for (let position = 1; position <= ruleCount; position += 1) {
      rules.push(fakeRule(`18.${subsection}.${position}`, ['18', `18.${subsection}`]))
    }
  }
  return rules
}

describe('remediationPackages', () => {
  it('splits 317 rules in 40 subsections into parts that never cut a subsection', () => {
    const rules = section18Rules()
    expect(rules).toHaveLength(317)

    const packages = remediationPackages(rules, 'section', vocabularyIndex, windows)

    expect(packages.length).toBeGreaterThan(1)
    const subsectionOf = (plan: PowerShellRulePlan) => plan.id.split('.').slice(1, 3).join('.')
    const partsBySubsection = new Map<string, Set<number>>()
    packages.forEach((remediationPackage, partIndex) => {
      for (const plan of remediationPackage.plans) {
        const parts = partsBySubsection.get(subsectionOf(plan)) ?? new Set<number>()
        parts.add(partIndex)
        partsBySubsection.set(subsectionOf(plan), parts)
      }
    })
    expect(partsBySubsection.size).toBe(40)
    expect([...partsBySubsection.values()].every((parts) => parts.size === 1)).toBe(true)
    expect(packages.reduce((total, remediationPackage) => total + remediationPackage.plans.length, 0)).toBe(317)
  })

  it('names each split part by its range and describes it', () => {
    const [first] = remediationPackages(section18Rules(), 'section', vocabularyIndex, windows)
    expect(first.baseName).toMatch(/^Windows-lockdown_cis_windows11-3\.0\.3-18-part1-18\.1\.1-to-18\.\d+\.\d+$/)
    expect(first.description).toMatch(/^Section 18, part 1 of \d+: rules 18\.1\.1 to 18\.\d+\.\d+\./)
  })

  it('gives one package per rule, named from the file-safe label and upstream id', () => {
    const rules = [fakeRule('1.1.1', ['1', '1.1']), fakeRule('1.1.2', ['1', '1.1'])]
    const packages = remediationPackages(rules, 'rule', vocabularyIndex, windows)
    expect(packages.map((remediationPackage) => remediationPackage.baseName)).toEqual([
      'Windows-lockdown_cis_windows11-3.0.3-1.1.1',
      'Windows-lockdown_cis_windows11-3.0.3-1.1.2',
    ])
    expect(packages[0].plans).toHaveLength(1)
    expect(packages[0].description).toContain('Rule 1.1.1')
  })

  it('counts the packages it would create', () => {
    const rules = section18Rules()
    expect(countRemediationPackages(rules, 'rule', vocabularyIndex, windows)).toBe(317)
    expect(countRemediationPackages(rules, 'section', vocabularyIndex, windows)).toBe(remediationPackages(rules, 'section', vocabularyIndex, windows).length)
  })
})
