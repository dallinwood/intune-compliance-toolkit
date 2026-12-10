import { beforeEach, describe, expect, it } from 'vitest'
import { buildBundleFiles, bundleBaseName, partDescription, serializeRulesJson } from './bundleFiles'
import { classifyRule, packChunks, type Chunk, type GeneratableRule } from './chunking'
import { createSelectionEntry } from './selectionEntry'
import type { PlatformGroup } from './platformGroups'
import { committedPlatformGroup, installCommittedPlatformGroups } from './testPlatformFixtures'
import { bashScriptFor, inlineRule, type InlineRuleOptions } from './testRuleFixtures'
import { committedVocabularyIndex } from './testVocabularyFixtures'

const vocabularyIndex = committedVocabularyIndex()
const MACOS = committedPlatformGroup('macos')

beforeEach(installCommittedPlatformGroups)

function generatable(options: InlineRuleOptions): GeneratableRule {
  const rule = inlineRule(options)
  const selection = { ...createSelectionEntry({ id: rule.id, path: 'unused' }), enabled: true }
  const result = classifyRule(rule, selection, ['27.0', '26.0', '15.0'], vocabularyIndex)
  if (result.kind !== 'generatable') throw new Error(`Expected generatable, got ${result.kind}`)
  return result.rule
}

function numbered(count: number, section: string, releaseTag = 'release_27.0'): GeneratableRule[] {
  return Array.from({ length: count }, (_, index) => generatable({ upstreamId: `${section}_rule_${index + 1}`, section, releaseTag }))
}

describe('buildBundleFiles', () => {
  it('names an unsplit section macOS-<source>-<release>-<section> with a discovery script and rules JSON', () => {
    const files = buildBundleFiles(MACOS, packChunks(numbered(2, 'auth'), vocabularyIndex, { scriptFor: bashScriptFor }), [], [], null)
    const paths = files.map((file) => file.path)

    expect(paths).toEqual([
      'macOS-mscp-release_27.0-auth-discovery.sh',
      'macOS-mscp-release_27.0-auth-rules.json',
    ])

    const script = files[0].content
    expect(script.startsWith('#!/bin/bash\n')).toBe(true)
    expect(script).toContain('"auth_rule_1":%s')

    expect(files[1].content).toBe(serializeRulesJson(packChunks(numbered(2, 'auth'), vocabularyIndex, { scriptFor: bashScriptFor })[0].ruleEntries))
    const rulesJson = JSON.parse(files[1].content)
    expect(rulesJson.Rules.map((entry: { SettingName: string }) => entry.SettingName)).toEqual(['auth_rule_1', 'auth_rule_2'])
  })

  it('adds -part<N> and the rule range only when a section splits into several chunks', () => {
    const paths = buildBundleFiles(MACOS, packChunks(numbered(3, 'os'), vocabularyIndex, { scriptFor: bashScriptFor, maxRulesPerChunk: 2 }), [], [], null).map((file) => file.path)

    expect(paths).toEqual([
      'macOS-mscp-release_27.0-os-part1-os_rule_1-to-os_rule_2-discovery.sh',
      'macOS-mscp-release_27.0-os-part1-os_rule_1-to-os_rule_2-rules.json',
      'macOS-mscp-release_27.0-os-part2-os_rule_3-to-os_rule_3-discovery.sh',
      'macOS-mscp-release_27.0-os-part2-os_rule_3-to-os_rule_3-rules.json',
    ])
  })

  it('gives every chunk distinct file names across sections, parts and release tags', () => {
    const rules = [
      ...numbered(5, 'os'),
      ...numbered(5, 'os', 'release_26.0'),
      ...numbered(3, 'auth'),
      ...numbered(4, 'system_settings'),
    ]
    const paths = buildBundleFiles(MACOS, packChunks(rules, vocabularyIndex, { scriptFor: bashScriptFor, maxRulesPerChunk: 2 }), [], [], null).map((file) => file.path)

    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toHaveLength(2 * (3 + 3 + 2 + 2))
  })

  it('omits manual-attestation.md when there are no entries', () => {
    expect(buildBundleFiles(MACOS, [], [], [], null)).toEqual([])
  })

  it('credits the sources it is given in manual-attestation.md', () => {
    const sourceNamed = (name: string, displayName: string, repositoryUrl: string) => ({
      name,
      display_name: displayName,
      provenance: 'official' as const,
      release_tag: 'release_1',
      commit_sha: 'abc',
      retrieved_date: '2026-10-20',
      repository_url: repositoryUrl,
      license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', rights_holder: 'Someone', modified: true as const },
      index_path: `${name}/_index.json`,
      rule_count: 1,
      releases: [],
    })
    const sources = [
      sourceNamed('mscp', 'NIST macOS Security Compliance Project', 'https://github.com/usnistgov/macos_security'),
      sourceNamed('asd_ism', 'ASD Information Security Manual', 'https://github.com/AustralianCyberSecurityCentre/ism-oscal'),
    ]
    const [report] = buildBundleFiles(MACOS, 
      [],
      [
        { id: 'mscp.os_x', title: 'X', reason: 'Y', additionalInfo: null, automatedSupportRuleIds: [] },
        { id: 'asd_ism.ism-1667', title: 'Z', reason: 'Y', additionalInfo: null, automatedSupportRuleIds: [] },
      ],
      sources,
      null,
    )

    expect(report.content).toContain('Rule content from the NIST macOS Security Compliance Project')
    expect(report.content).toContain('Rule content from the ASD Information Security Manual')
  })

  it('throws rather than overwrite a file when two chunks would produce the same name', () => {
    const [chunk] = packChunks(numbered(1, 'os'), vocabularyIndex, { scriptFor: bashScriptFor })
    const duplicate: Chunk = { ...chunk }

    expect(() => buildBundleFiles(MACOS, [chunk, duplicate], [], [], null)).toThrow(/same name/)
  })

  it('adds supporting-checks.md only when its content is given', () => {
    const without = buildBundleFiles(MACOS, [], [], [], null).map((file) => file.path)
    const withFile = buildBundleFiles(MACOS, [], [], [], '# Supporting checks\n')
    expect(without).toEqual([])
    expect(withFile.map((file) => file.path)).toEqual(['supporting-checks.md'])
    expect(withFile[0].content).toBe('# Supporting checks\n')
  })
})

describe('split part names', () => {
  const WINDOWS: PlatformGroup = { ...MACOS, id: 'windows', label: 'Windows' }
  const splitChunk: Chunk = {
    sourceName: 'lockdown_cis_windows11',
    releaseTag: '3.0.3',
    section: '18',
    partNumber: 1,
    partCount: 4,
    firstRuleId: '18.1.1.1',
    lastRuleId: '18.4.7',
    rules: [],
    ruleEntries: [],
  }

  it('names a split part with its range', () => {
    expect(bundleBaseName(splitChunk, WINDOWS)).toBe('Windows-lockdown_cis_windows11-3.0.3-18-part1-18.1.1.1-to-18.4.7')
    const macosChunk = { ...splitChunk, sourceName: 'mscp', releaseTag: '2.0', section: 'auditing', partNumber: 2, firstRuleId: 'audit_a', lastRuleId: 'audit_z' }
    expect(bundleBaseName(macosChunk, MACOS)).toBe('macOS-mscp-2.0-auditing-part2-audit_a-to-audit_z')
  })

  it('makes the range ids and the platform label file-safe', () => {
    const chunk = { ...splitChunk, firstRuleId: 'a b/c', lastRuleId: 'x:y' }
    expect(bundleBaseName(chunk, { ...WINDOWS, label: 'Windows 11' })).toBe('Windows-11-lockdown_cis_windows11-3.0.3-18-part1-a_b_c-to-x_y')
  })

  it('describes a split part by section, part and range', () => {
    expect(partDescription({ ...splitChunk, partNumber: 2, firstRuleId: '18.4.1', lastRuleId: '18.9.12' })).toBe(
      'Section 18, part 2 of 4: rules 18.4.1 to 18.9.12',
    )
  })

  it('keeps an unsplit chunk on its plain name and has no part description', () => {
    const unsplit = { ...splitChunk, partNumber: null, partCount: 1 }
    expect(bundleBaseName(unsplit, WINDOWS)).toBe('Windows-lockdown_cis_windows11-3.0.3-18')
    expect(partDescription(unsplit)).toBeNull()
  })
})
