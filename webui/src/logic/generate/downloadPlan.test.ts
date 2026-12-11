import { beforeEach, describe, expect, it } from 'vitest'
import type { CheckItem, Rule } from '../../types/library'
import { buildBundleFiles, MANUAL_ATTESTATION_FILE } from '../bundleFiles'
import { classifyRule, packChunks, type GeneratableRule } from '../chunking'
import type { MappingHop } from '../indirectMappings'
import { createSelectionEntry } from '../selectionEntry'
import { SUPPORTING_CHECKS_FILE } from '../supportingChecksReport'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { MACOS_WITHOUT_VERSION, applicabilityOfVersions, bashScriptFor, inlineRule, macosCheck, numberOdv, ruleWithOdvs } from '../testRuleFixtures'
import { committedVocabularyIndex } from '../testVocabularyFixtures'
import { SYSTEM_USER_SETTINGS_NOTE, SYSTEM_USER_SETTINGS_REASON } from '../powershellPlan'
import { downloadFiles, planDownload, type DownloadPlanInput } from './downloadPlan'
import type { GeneratorContext } from './registry'
import type { ScopedRule, ScopeResult } from './scope'

const vocabularyIndex = committedVocabularyIndex()
const macos = committedPlatformGroup('macos')
const context: GeneratorContext = { platform: macos, coveredVersions: ['27.0', '26.0', '15.0'], vocabularyIndex, sources: [], allVersionsRuleIds: new Set(), includeUserSettingRuleIds: new Set(), remediationPackaging: 'section' }

beforeEach(installCommittedPlatformGroups)

function scopedRule(rule: Rule, overrides: Partial<Omit<ScopedRule, 'platforms'>> = {}): ScopedRule {
  const outputs = overrides.outputs ?? ['compliance']
  const included = overrides.included ?? true
  return {
    ruleId: rule.id,
    placement: 'primary',
    groupKey: 'mscp|cis_lvl1',
    groupKeys: ['mscp|cis_lvl1'],
    viaRelated: false,
    isSeed: false,
    supports: [],
    platforms: [{ platformId: 'macos', outputs, included }],
    ...overrides,
    outputs,
    included,
  }
}

function supportOf(controlId: string, hopCount = 1): ScopedRule['supports'][number] {
  const hop = { fromRuleId: 'mscp.hop_from', toRuleId: controlId, step: 'supports', link: { mapping: 'test' } }
  return { controlId, path: Array.from({ length: hopCount }, () => hop as unknown as MappingHop) }
}

function manualAnchor(upstreamId: string): Rule {
  return inlineRule({ upstreamId, overrides: { assessment: { status: 'manual', manual_reason: 'inherent' }, check: null } })
}

function scopeOf(scopedRules: ScopedRule[], anchorIds: string[]): ScopeResult {
  return {
    primary: scopedRules,
    linked: [],
    linkedGroups: [],
    anchorIds,
    automatableControlIds: [],
    cannotGenerate: [],
    counts: { primary: scopedRules.length, linked: 0, related: 0, automatableControls: 0, total: scopedRules.length },
  }
}

function planInput(scopedRules: ScopedRule[], rules: Rule[], anchors: Rule[] = []): DownloadPlanInput {
  return {
    scope: scopeOf(
      scopedRules,
      anchors.map((anchor) => anchor.id),
    ),
    outputs: ['compliance'],
    platform: 'macos',
    rulesById: new Map(rules.map((rule) => [rule.id, rule])),
    anchorRulesById: new Map(anchors.map((anchor) => [anchor.id, anchor])),
    selections: {},
    context,
  }
}

function ruleNeedingValue(): Rule {
  return ruleWithOdvs([numberOdv({ recommended: null as unknown as number })], { id: 'mscp.needs_value', title: 'Needs value' })
}

describe('planDownload', () => {
  it('leaves rules needing a value out without blocking', () => {
    const needsValue = ruleNeedingValue()
    const fine = inlineRule({ upstreamId: 'fine_rule' })
    const plan = planDownload(planInput([scopedRule(needsValue), scopedRule(fine)], [needsValue, fine]))

    expect(plan.needsValue.map((entry) => entry.id)).toEqual(['mscp.needs_value'])
    expect(plan.byOutput[0].generatable.map((rule) => rule.id)).toEqual(['mscp.fine_rule'])
    expect(plan.ruleCount).toBe(1)
    expect(downloadFiles(plan, context).map((file) => file.path)).toContain('macOS-mscp-release_27.0-os-rules.json')
  })

  it('lists a rule needing a value once even when it targets several outputs', () => {
    const needsValue = ruleNeedingValue()
    const input: DownloadPlanInput = {
      ...planInput([scopedRule(needsValue, { outputs: ['compliance', 'remediation'] })], [needsValue]),
      outputs: ['compliance', 'remediation'],
    }
    expect(planDownload(input).needsValue).toHaveLength(1)
  })

  it('moves rules the full check rejects to cannot generate', () => {
    const noCheck = inlineRule({ upstreamId: 'no_check', overrides: { check: macosCheck(null) } })
    const plan = planDownload(planInput([scopedRule(noCheck)], [noCheck]))

    expect(plan.byOutput[0].generatable).toEqual([])
    expect(plan.byOutput[0].cannotGenerate).toEqual([
      { id: 'mscp.no_check', title: 'Rule no_check', reason: 'mSCP has no check for macOS 15.0.', includeChoice: null },
    ])
    expect(plan.needsValue).toEqual([])
  })

  it('offers to include a rule mSCP maps to no macOS version for all versions, and leaves it out by default', () => {
    const noVersion = inlineRule({ upstreamId: 'no_version', overrides: { applicability: MACOS_WITHOUT_VERSION } })
    const plan = planDownload(planInput([scopedRule(noVersion)], [noVersion]))

    expect(plan.byOutput[0].cannotGenerate).toEqual([
      { id: 'mscp.no_version', title: 'Rule no_version', reason: 'mSCP does not map this rule to any macOS version.', includeChoice: 'all-versions' },
    ])
    expect(plan.includedForAllVersions).toEqual([])
    expect(plan.ruleCount).toBe(0)
  })

  it('generates a no-version rule the user included for all macOS versions, with a note, into the download', () => {
    const noVersion = inlineRule({ upstreamId: 'no_version', overrides: { applicability: MACOS_WITHOUT_VERSION } })
    const listed = inlineRule({ upstreamId: 'listed_rule' })
    const allVersionsContext: GeneratorContext = { ...context, allVersionsRuleIds: new Set([noVersion.id, listed.id]) }
    const plan = planDownload({ ...planInput([scopedRule(noVersion), scopedRule(listed)], [noVersion, listed]), context: allVersionsContext })

    expect(plan.byOutput[0].cannotGenerate).toEqual([])
    expect(plan.byOutput[0].generatable.map((rule) => rule.id)).toEqual(['mscp.no_version', 'mscp.listed_rule'])
    // Only a rule that really needed the assumption is flagged, not one mSCP maps to versions.
    expect(plan.includedForAllVersions).toEqual([{ id: 'mscp.no_version', title: 'Rule no_version' }])
    expect(plan.ruleCount).toBe(2)
    const rulesJson = downloadFiles(plan, allVersionsContext).find((file) => file.path === 'macOS-mscp-release_27.0-os-rules.json')
    expect(rulesJson?.content).toContain('no_version')
  })

  it('skips rules that are switched off', () => {
    const rule = inlineRule({ upstreamId: 'off_rule' })
    const plan = planDownload(planInput([scopedRule(rule, { included: false })], [rule]))
    expect(plan.byOutput[0].generatable).toEqual([])
    expect(plan.supportingChecksMarkdown).toBeNull()
  })

  it('lists only anchors covered by a generatable rule', () => {
    const covered = manualAnchor('covered_control')
    const uncovered = manualAnchor('uncovered_control')
    const supporter = inlineRule({ upstreamId: 'supporter' })
    const plan = planDownload(planInput([scopedRule(supporter, { supports: [supportOf(covered.id)] })], [supporter], [covered, uncovered]))

    expect(plan.manual.map((entry) => entry.id)).toEqual(['mscp.covered_control'])
    expect(plan.manual[0].automatedSupportRuleIds).toEqual(['mscp.supporter'])
  })

  it('omits the checklist file when no control is automatable', () => {
    const anchor = manualAnchor('manual_control')
    const plan = planDownload(planInput([], [], [anchor]))

    expect(plan.manual).toEqual([])
    expect(plan.byOutput[0].generatable).toEqual([])
    expect(downloadFiles(plan, context)).toEqual([])
  })

  it('omits the checklist file for a control whose only supporter is switched off', () => {
    const anchor = manualAnchor('manual_control')
    const supporter = inlineRule({ upstreamId: 'supporter' })
    const plan = planDownload(planInput([scopedRule(supporter, { supports: [supportOf(anchor.id)], included: false })], [supporter], [anchor]))

    expect(plan.manual).toEqual([])
    expect(downloadFiles(plan, context).map((file) => file.path)).not.toContain(MANUAL_ATTESTATION_FILE)
  })

  it('credits the generatable rules that support a manual anchor', () => {
    const anchor = manualAnchor('manual_control')
    const supporter = inlineRule({ upstreamId: 'supporter' })
    const unrelated = inlineRule({ upstreamId: 'unrelated' })
    const plan = planDownload(
      planInput([scopedRule(supporter, { supports: [supportOf(anchor.id)] }), scopedRule(unrelated)], [supporter, unrelated], [anchor]),
    )
    expect(plan.manual[0].automatedSupportRuleIds).toEqual(['mscp.supporter'])
  })

  it('lists supporting checks as included and switched-off rules as excluded', () => {
    const anchor = manualAnchor('manual_control')
    const seed = inlineRule({ upstreamId: 'seed_rule' })
    const direct = inlineRule({ upstreamId: 'direct_supporter' })
    const excluded = inlineRule({ upstreamId: 'excluded_supporter' })
    const plan = planDownload(
      planInput(
        [
          scopedRule(seed),
          scopedRule(direct, { supports: [supportOf(anchor.id)] }),
          scopedRule(excluded, { supports: [supportOf(anchor.id, 2)], included: false }),
        ],
        [seed, direct, excluded],
        [anchor],
      ),
    )
    const markdown = plan.supportingChecksMarkdown ?? ''
    expect(markdown).toContain('## Direct')
    expect(markdown).toContain('direct_supporter')
    expect(markdown).not.toContain('seed_rule')
    expect(markdown).toContain('## Excluded by you')
    expect(markdown).toContain('excluded_supporter')
    expect(downloadFiles(plan, context).map((file) => file.path)).toContain(SUPPORTING_CHECKS_FILE)
  })

  it('never lists a seed as a supporting check, even when it also supports an anchor', () => {
    const anchor = manualAnchor('manual_control')
    const seedSupporter = inlineRule({ upstreamId: 'seed_supporter' })
    const removedSeedSupporter = inlineRule({ upstreamId: 'removed_seed_supporter' })
    const direct = inlineRule({ upstreamId: 'direct_supporter' })
    const plan = planDownload(
      planInput(
        [
          scopedRule(seedSupporter, { isSeed: true, supports: [supportOf(anchor.id)] }),
          scopedRule(removedSeedSupporter, { isSeed: true, supports: [supportOf(anchor.id)], included: false }),
          scopedRule(direct, { supports: [supportOf(anchor.id)] }),
        ],
        [seedSupporter, removedSeedSupporter, direct],
        [anchor],
      ),
    )
    const markdown = plan.supportingChecksMarkdown ?? ''
    expect(markdown).toContain('direct_supporter')
    expect(markdown).not.toContain('seed_supporter')
    expect(plan.manual[0].automatedSupportRuleIds).toEqual(['mscp.direct_supporter', 'mscp.seed_supporter'])
  })

  it('produces the same compliance files as today for a hand-picked selection', () => {
    const rules = [inlineRule({ upstreamId: 'rule_a' }), inlineRule({ upstreamId: 'rule_b', section: 'auth' })]
    const plan = planDownload(planInput(rules.map((rule) => scopedRule(rule, { groupKey: 'selected-rules', groupKeys: ['selected-rules'] })), rules))

    const legacyRules: GeneratableRule[] = rules.map((rule) => {
      const result = classifyRule(rule, createSelectionEntry({ id: rule.id, path: 'unused' }), context.coveredVersions, vocabularyIndex)
      if (result.kind !== 'generatable') throw new Error('expected generatable')
      return result.rule
    })
    expect(downloadFiles(plan, context)).toEqual(buildBundleFiles(macos, packChunks(legacyRules, vocabularyIndex, { scriptFor: bashScriptFor }), [], [], null))
  })
})

describe('planDownload with rules that read the signed-in user settings', () => {
  const windows = committedPlatformGroup('windows')
  const windowsContext: GeneratorContext = { ...context, platform: windows, coveredVersions: ['11'], includeUserSettingRuleIds: new Set() }

  function userSettingRule(): Rule {
    const base = inlineRule({ upstreamId: '19.1.1', section: '19', releaseTag: '3.0.3' })
    const check = {
      name: null,
      language: 'powershell',
      default: { shell: "if ((Get-ItemProperty 'HKCU:\\Software\\Fake').Value -ne 1) { exit 1 }", result: null, additional_info: null },
      by_version: {},
    } as CheckItem
    return {
      ...base,
      id: 'lockdown_cis_windows11.19.1.1',
      source: { ...base.source, name: 'lockdown_cis_windows11' },
      applicability: applicabilityOfVersions({ 'Windows 11': [] }),
      check: { Windows: [check] },
    }
  }

  function windowsInput(rule: Rule, includedContext: GeneratorContext): DownloadPlanInput {
    return { ...planInput([scopedRule(rule)], [rule]), platform: 'windows', context: includedContext }
  }

  it('leaves the rule out by default and offers to include it anyway', () => {
    const rule = userSettingRule()
    const plan = planDownload(windowsInput(rule, windowsContext))

    expect(plan.byOutput[0].generatable).toEqual([])
    expect(plan.byOutput[0].cannotGenerate).toEqual([
      { id: rule.id, title: rule.title, reason: SYSTEM_USER_SETTINGS_REASON, includeChoice: 'user-settings' },
    ])
    expect(plan.ruleCount).toBe(0)
  })

  it('generates an included rule with its rules JSON description starting with the SYSTEM note', () => {
    const rule = userSettingRule()
    const includedContext: GeneratorContext = { ...windowsContext, includeUserSettingRuleIds: new Set([rule.id]) }
    const plan = planDownload(windowsInput(rule, includedContext))

    expect(plan.byOutput[0].cannotGenerate).toEqual([])
    expect(plan.byOutput[0].generatable.map((generated) => generated.id)).toEqual([rule.id])
    const rulesJson = downloadFiles(plan, includedContext).find((file) => file.path.endsWith('-rules.json'))
    const description = JSON.parse(rulesJson?.content as string).Rules[0].RemediationStrings[0].Description as string
    expect(description.startsWith(SYSTEM_USER_SETTINGS_NOTE)).toBe(true)
  })
})
