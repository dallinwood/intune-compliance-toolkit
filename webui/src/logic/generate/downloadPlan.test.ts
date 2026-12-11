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
import { upstreamRuleId } from '../ruleDisplay'
import { SYSTEM_USER_SETTINGS_NOTE, SYSTEM_USER_SETTINGS_REASON } from '../powershellPlan'
import { downloadFiles, mergedManualEntries, mergedSupportingChecks, planDownload, resourceBreakdown, runDownloadFiles, type DownloadPlanInput, type PlatformRun } from './downloadPlan'
import type { GeneratorContext } from './registry'
import type { ScopedRule, ScopeResult } from './scope'

const vocabularyIndex = committedVocabularyIndex()
const macos = committedPlatformGroup('macos')
const context: GeneratorContext = { platform: macos, coveredVersions: ['27.0', '26.0', '15.0'], vocabularyIndex, sources: [], allVersionsRuleIds: new Set(), includeUserSettingRuleIds: new Set(), remediationPackaging: 'section' }

beforeEach(installCommittedPlatformGroups)

function scopedRule(rule: Rule, overrides: Partial<Omit<ScopedRule, 'platforms'>> = {}, platformId = 'macos'): ScopedRule {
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
    platforms: [{ platformId, outputs, included }],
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

function supportingChecksMarkdownOf(plan: ReturnType<typeof planDownload>): string {
  return downloadFiles(plan, context).find((file) => file.path === SUPPORTING_CHECKS_FILE)?.content ?? ''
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
    expect(plan.supportingChecks).toEqual({ included: [], excluded: [] })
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
    const markdown = supportingChecksMarkdownOf(plan)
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
    const markdown = supportingChecksMarkdownOf(plan)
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
    return { ...planInput([scopedRule(rule, {}, 'windows')], [rule]), platform: 'windows', context: includedContext }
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

describe('planDownload per platform', () => {
  it('ignores a rule whose entry for the planned platform is not included, even when another platform includes it', () => {
    const rule = inlineRule({ upstreamId: 'split_rule' })
    const split: ScopedRule = {
      ...scopedRule(rule),
      platforms: [
        { platformId: 'macos', outputs: ['compliance'], included: false },
        { platformId: 'windows', outputs: ['compliance'], included: true },
      ],
      included: true,
    }
    const plan = planDownload(planInput([split], [rule]))
    expect(plan.byOutput[0].generatable).toEqual([])
    expect(plan.ruleCount).toBe(0)
  })

  it('ignores a rule that is not on the planned platform at all', () => {
    const rule = inlineRule({ upstreamId: 'windows_only' })
    const plan = planDownload(planInput([scopedRule(rule, {}, 'windows')], [rule]))
    expect(plan.byOutput[0].generatable).toEqual([])
  })

  it('uses the outputs of the planned platform entry, not the union', () => {
    const rule = inlineRule({ upstreamId: 'entry_outputs' })
    const entryScoped: ScopedRule = {
      ...scopedRule(rule),
      platforms: [{ platformId: 'macos', outputs: ['compliance'], included: true }],
      outputs: ['compliance', 'remediation'],
    }
    const input: DownloadPlanInput = { ...planInput([entryScoped], [rule]), outputs: ['compliance', 'remediation'] }
    const plan = planDownload(input)
    expect(plan.byOutput.map((outputPlan) => [outputPlan.output, outputPlan.generatable.length])).toEqual([
      ['compliance', 1],
      ['remediation', 0],
    ])
  })
})

describe('runDownloadFiles', () => {
  const windows = committedPlatformGroup('windows')
  const windowsContext: GeneratorContext = { ...context, platform: windows, coveredVersions: ['11'] }

  function windowsRule(upstreamId: string): Rule {
    const base = inlineRule({ upstreamId, section: '1', releaseTag: '3.0.3' })
    const check = { name: null, language: 'powershell', default: { shell: 'exit 0', result: null, additional_info: null }, by_version: {} } as CheckItem
    return {
      ...base,
      id: `lockdown_cis_windows11.${upstreamId}`,
      source: { ...base.source, name: 'lockdown_cis_windows11' },
      applicability: applicabilityOfVersions({ 'Windows 11': [] }),
      check: { Windows: [check] },
    }
  }

  function macosRun(scopedRules: ScopedRule[], rules: Rule[], anchors: Rule[] = []): PlatformRun {
    return { group: macos, context, plan: planDownload(planInput(scopedRules, rules, anchors)) }
  }

  function windowsRun(scopedRules: ScopedRule[], rules: Rule[], anchors: Rule[] = []): PlatformRun {
    const plan = planDownload({ ...planInput(scopedRules, rules, anchors), platform: 'windows', context: windowsContext })
    return { group: windows, context: windowsContext, plan }
  }

  function twoPlatformRuns(): { runs: PlatformRun[]; macosRuleId: string; windowsRuleId: string } {
    const anchor = manualAnchor('a1')
    const macosRule = inlineRule({ upstreamId: 'm1' })
    const windowsOnly = windowsRule('w1')
    return {
      runs: [
        macosRun([scopedRule(macosRule, { supports: [supportOf(anchor.id)] })], [macosRule], [anchor]),
        windowsRun([scopedRule(windowsOnly, { supports: [supportOf(anchor.id)] }, 'windows')], [windowsOnly], [anchor]),
      ],
      macosRuleId: macosRule.id,
      windowsRuleId: windowsOnly.id,
    }
  }

  it('gives exactly the single-platform files for one macOS run', () => {
    const rules = [inlineRule({ upstreamId: 'rule_a' }), inlineRule({ upstreamId: 'rule_b', section: 'auth' })]
    const run = macosRun(rules.map((rule) => scopedRule(rule)), rules)
    expect(runDownloadFiles([run])).toEqual(downloadFiles(run.plan, context))
    expect(runDownloadFiles([run]).length).toBeGreaterThan(0)
  })

  it('gives exactly the single-platform files for one Windows run', () => {
    const rule = windowsRule('1.1.1')
    const run = windowsRun([scopedRule(rule, {}, 'windows')], [rule])
    expect(runDownloadFiles([run])).toEqual(downloadFiles(run.plan, windowsContext))
    expect(runDownloadFiles([run]).length).toBeGreaterThan(0)
  })

  it('puts each platform under its folder and the shared reports once at the root', () => {
    const paths = runDownloadFiles(twoPlatformRuns().runs).map((file) => file.path)

    const rootPaths = paths.filter((path) => !path.includes('/'))
    expect([...rootPaths].sort()).toEqual([MANUAL_ATTESTATION_FILE, SUPPORTING_CHECKS_FILE].sort())
    const platformPaths = paths.filter((path) => path.includes('/'))
    expect(platformPaths.every((path) => path.startsWith('macOS/') || path.startsWith('Windows/'))).toBe(true)
    expect(platformPaths.some((path) => path.startsWith('macOS/'))).toBe(true)
    expect(platformPaths.some((path) => path.startsWith('Windows/'))).toBe(true)
  })

  it('merges a control supported on both platforms into one attestation entry with every supporter', () => {
    const { runs, macosRuleId, windowsRuleId } = twoPlatformRuns()
    const merged = mergedManualEntries(runs)

    expect(merged).toHaveLength(1)
    expect(merged[0].automatedSupportRuleIds).toEqual([macosRuleId, windowsRuleId])
  })

  it('lists the supporting checks of both platforms in the merged report', () => {
    const anchor = manualAnchor('a1')
    const sharedMacosRule = inlineRule({ upstreamId: 'shared_supporter' })
    const sharedWindowsRule = windowsRule('shared_supporter')
    const runs = [
      macosRun([scopedRule(sharedMacosRule, { supports: [supportOf(anchor.id)] })], [sharedMacosRule], [anchor]),
      windowsRun([scopedRule(sharedWindowsRule, { supports: [supportOf(anchor.id)] }, 'windows')], [sharedWindowsRule], [anchor]),
    ]
    const merged = mergedSupportingChecks(runs)
    expect(merged.included.map((entry) => entry.ruleId)).toEqual([sharedMacosRule.id, sharedWindowsRule.id])
  })

  it('orders the merged attestation by control id, whichever platform supports the control', () => {
    const laterControl = manualAnchor('b_control')
    const earlierControl = manualAnchor('a_control')
    const macosSupporter = inlineRule({ upstreamId: 'macos_supporter' })
    const windowsSupporter = windowsRule('windows_supporter')
    const runs = [
      macosRun([scopedRule(macosSupporter, { supports: [supportOf(laterControl.id)] })], [macosSupporter], [laterControl, earlierControl]),
      windowsRun([scopedRule(windowsSupporter, { supports: [supportOf(earlierControl.id)] }, 'windows')], [windowsSupporter], [laterControl, earlierControl]),
    ]

    expect(mergedManualEntries(runs).map((entry) => entry.id)).toEqual([earlierControl.id, laterControl.id])
  })

  it('orders the merged supporting checks by rule id and keeps a repeated rule in that order', () => {
    const anchor = manualAnchor('a1')
    const supportsAnchor = { supports: [supportOf(anchor.id)] }
    const zetaRule = inlineRule({ upstreamId: 'zeta_supporter' })
    const alphaRule = inlineRule({ upstreamId: 'alpha_supporter' })
    const windowsAlphaRule = windowsRule('alpha_supporter')
    const runs = [
      macosRun([scopedRule(zetaRule, supportsAnchor), scopedRule(alphaRule, supportsAnchor)], [zetaRule, alphaRule], [anchor]),
      windowsRun([scopedRule(windowsAlphaRule, supportsAnchor, 'windows')], [windowsAlphaRule], [anchor]),
    ]

    const upstreamIds = mergedSupportingChecks(runs).included.map((entry) => upstreamRuleId(entry.ruleId))
    expect(upstreamIds).toEqual(['alpha_supporter', 'alpha_supporter', 'zeta_supporter'])
  })

  it('never lists a rule as excluded when another platform includes it', () => {
    const anchor = manualAnchor('a1')
    const sharedRule = inlineRule({ upstreamId: 'shared_supporter' })
    const supportsAnchor = { supports: [supportOf(anchor.id)] }
    const runs = [
      macosRun([scopedRule(sharedRule, { ...supportsAnchor, included: false })], [sharedRule], [anchor]),
      macosRun([scopedRule(sharedRule, supportsAnchor)], [sharedRule], [anchor]),
    ]
    expect(runs[0].plan.supportingChecks.excluded.map((entry) => entry.ruleId)).toEqual([sharedRule.id])

    const merged = mergedSupportingChecks(runs)

    expect(merged.included.map((entry) => entry.ruleId)).toEqual([sharedRule.id])
    expect(merged.excluded).toEqual([])
  })
})

describe('resourceBreakdown', () => {
  it('returns no items for a platform that builds nothing for the chosen outputs', () => {
    const rule = inlineRule({ upstreamId: 'only_compliance' })
    const input: DownloadPlanInput = { ...planInput([scopedRule(rule)], [rule]), outputs: ['remediation'] }
    const run: PlatformRun = { group: macos, context, plan: planDownload(input) }
    expect(resourceBreakdown([run], ['remediation'])).toEqual([{ platformId: 'macos', label: 'macOS', items: [] }])
  })

  it('counts the compliance policies a platform builds', () => {
    const rule = inlineRule({ upstreamId: 'counted' })
    const run: PlatformRun = { group: macos, context, plan: planDownload(planInput([scopedRule(rule)], [rule])) }
    expect(resourceBreakdown([run], ['compliance', 'remediation'])).toEqual([
      { platformId: 'macos', label: 'macOS', items: [{ output: 'compliance', count: 1 }] },
    ])
  })
})
