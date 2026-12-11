import { describe, expect, it } from 'vitest'
import type { Applicability } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { NO_TARGET_KEY, targetKeysOf } from '../applicability'
import type { MappedRule } from '../mappingIndex'
import {
  SELECTED_RULES_GROUP,
  benchmarkRuleCount,
  coverageBreakdown,
  frameworkRuleCount,
  groupKeyParts,
  overrideForInclusion,
  resolveScope,
  scopeRuleKeysOf,
  type ScopeResult,
  scopedRuleRelation,
  type ScopeInput,
  type ScopedRule,
} from './scope'
import { setPlatformGroups } from '../platformGroups'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'
import { applicabilityOfVersions } from '../testRuleFixtures'

// Several describe blocks resolve a scope while collecting, before any beforeEach runs.
installCommittedPlatformGroups()

// Windows as a platform whose platforms file entry lists no outputs, so no generator covers it.
function withWindowsOutputsRemoved<Result>(run: () => Result): Result {
  setPlatformGroups([committedPlatformGroup('macos'), { ...committedPlatformGroup('windows'), outputs: {} }])
  try {
    return run()
  } finally {
    installCommittedPlatformGroups()
  }
}

type ByRule = Map<string, MappedRule[]>

function entry(rule: string, direction: MappedRule['direction']): MappedRule {
  return {
    rule,
    relation: direction === 'related' ? 'related' : 'supports',
    direction,
    mapping: 'm',
    note: null,
    release: 'r1',
    selfRelease: 'r1',
  }
}

// `from` supports `to`.
function supports(byRule: ByRule, from: string, to: string) {
  byRule.set(from, [...(byRule.get(from) ?? []), entry(to, 'outgoing')])
  byRule.set(to, [...(byRule.get(to) ?? []), entry(from, 'incoming')])
}

function related(byRule: ByRule, first: string, second: string) {
  byRule.set(first, [...(byRule.get(first) ?? []), entry(second, 'related')])
  byRule.set(second, [...(byRule.get(second) ?? []), entry(first, 'related')])
}

interface RowOptions {
  status: 'automated' | 'manual'
  benchmarks?: string[]
  checkTypes?: string[]
  targetKeys?: string[]
  applicability?: Applicability
  remediationTypes?: string[]
}

const APPLICABILITY_BY_SOURCE: Record<string, Applicability> = {
  mscp: applicabilityOfVersions({ 'macOS 27.0': [] }),
  lockdown_cis_windows11: applicabilityOfVersions({ 'Windows 11': [] }),
  cac_cis_rhel9: applicabilityOfVersions({ 'Linux RHEL-9': [] }),
}
const NO_TARGET: Applicability = [{ target: null, version: null, benchmarks: [] }]

function row(ruleId: string, options: RowOptions): RuleRow {
  const sourceName = ruleId.slice(0, ruleId.indexOf('.'))
  const applicability = options.applicability ?? APPLICABILITY_BY_SOURCE[sourceName] ?? NO_TARGET
  return {
    ref: { id: ruleId, path: `${ruleId}.json` },
    title: ruleId,
    targetKeys: options.targetKeys ?? targetKeysOf(applicability),
    section: 's',
    sectionPath: ['s'],
    sourceName,
    releaseTag: 'r1',
    assessment: options.status === 'automated' ? { status: 'automated', manual_reason: null } : { status: 'manual', manual_reason: 'no_check' },
    architecture: null,
    applicability,
    scopeKeys: [],
    benchmarks: options.benchmarks ?? [],
    tags: [],
    hasOdv: false,
    checkTypes: options.checkTypes ?? (options.status === 'automated' ? ['bash'] : []),
    remediationTypes: options.remediationTypes ?? [],
  }
}

function rowsOf(rows: RuleRow[]): Map<string, RuleRow> {
  return new Map(rows.map((ruleRow) => [ruleRow.ref.id, ruleRow]))
}

function scopeInput(overrides: Partial<ScopeInput> & Pick<ScopeInput, 'rowsById' | 'byRule'>): ScopeInput {
  return {
    outputs: ['compliance'],
    platforms: ['macos'],
    mode: 'frameworks',
    frameworks: ['mscp', 'ism', 'lockdown_cis_windows11'],
    benchmarks: ['e8_ml1'],
    selectedRuleIds: new Set(),
    followRelated: false,
    disabledLinkedGroups: [],
    ruleOverrides: {},
    ...overrides,
  }
}

function ruleIds(rules: readonly ScopedRule[]): string[] {
  return rules.map((scopedRule) => scopedRule.ruleId)
}

function scopedRule(rules: readonly ScopedRule[], ruleId: string): ScopedRule {
  const found = rules.find((candidate) => candidate.ruleId === ruleId)
  if (found === undefined) throw new Error(`${ruleId} is not in the list`)
  return found
}

// mscp.direct carries e8_ml1 itself. ism.anchor (manual, e8_ml1) is supported straight by mscp.supporter.
// ism.deep_anchor (manual, e8_ml1) is supported by nist_800_53.control (manual), which mscp.deep supports.
function frameworkFixture() {
  const rowsById = rowsOf([
    row('mscp.direct', { status: 'automated', benchmarks: ['e8_ml1'] }),
    row('mscp.supporter', { status: 'automated' }),
    row('mscp.deep', { status: 'automated' }),
    row('mscp.no_check', { status: 'automated', checkTypes: [] }),
    row('ism.anchor', { status: 'manual', benchmarks: ['e8_ml1'] }),
    row('ism.deep_anchor', { status: 'manual', benchmarks: ['e8_ml1'] }),
    row('nist_800_53.control', { status: 'manual' }),
    row('lockdown_cis_windows11.windows_check', { status: 'automated', benchmarks: ['e8_ml1'], checkTypes: ['powershell'], targetKeys: ['Windows'] }),
    row('lockdown_cis_windows11.windows_manual', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: ['Windows'] }),
  ])
  const byRule: ByRule = new Map()
  supports(byRule, 'mscp.supporter', 'ism.anchor')
  supports(byRule, 'mscp.no_check', 'ism.anchor')
  supports(byRule, 'nist_800_53.control', 'ism.deep_anchor')
  supports(byRule, 'mscp.deep', 'nist_800_53.control')
  supports(byRule, 'lockdown_cis_windows11.windows_check', 'ism.anchor')
  return { rowsById, byRule }
}

describe('resolveScope', () => {
  it('seeds automated rules carrying a chosen benchmark as primary', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    const direct = scopedRule(result.primary, 'mscp.direct')
    expect(direct).toMatchObject({
      placement: 'primary',
      groupKey: 'mscp|e8_ml1',
      groupKeys: ['mscp|e8_ml1'],
      viaRelated: false,
      isSeed: true,
      supports: [],
      outputs: ['compliance'],
      included: true,
      platforms: [{ platformId: 'macos', outputs: ['compliance'], included: true }],
    })
  })

  it('groups a seed under the first chosen benchmark it carries and lists every one', () => {
    const rowsById = rowsOf([row('mscp.both', { status: 'automated', benchmarks: ['cis_lvl1', 'e8_ml1'] })])
    const result = resolveScope(scopeInput({ rowsById, byRule: new Map(), frameworks: ['mscp'], benchmarks: ['e8_ml1', 'cis_lvl1'] }))
    expect(scopedRule(result.primary, 'mscp.both')).toMatchObject({ groupKey: 'mscp|e8_ml1', groupKeys: ['mscp|e8_ml1', 'mscp|cis_lvl1'] })
  })

  it('a framework with no chosen benchmark seeds all its rules', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), frameworks: ['mscp'], benchmarks: [] }))
    expect(ruleIds(result.primary)).toEqual(['mscp.deep', 'mscp.direct', 'mscp.supporter'])
    for (const primaryRule of result.primary) expect(primaryRule).toMatchObject({ groupKey: 'mscp', groupKeys: ['mscp'], isSeed: true })
    expect(result.cannotGenerate.map(({ ruleId, groupKey }) => ({ ruleId, groupKey }))).toEqual([{ ruleId: 'mscp.no_check', groupKey: 'mscp' }])
    expect(result.anchorIds).toEqual([])
  })

  it('chosen benchmarks narrow only their own framework', () => {
    const rowsById = rowsOf([
      row('mscp.cis', { status: 'automated', benchmarks: ['cis_lvl1'] }),
      row('mscp.plain', { status: 'automated' }),
      row('ism.e8_control', { status: 'manual', benchmarks: ['e8_ml1'] }),
      row('ism.other_control', { status: 'manual' }),
    ])
    const result = resolveScope(scopeInput({ rowsById, byRule: new Map(), frameworks: ['mscp', 'ism'], benchmarks: ['e8_ml1'] }))
    expect(ruleIds(result.primary)).toEqual(['mscp.cis', 'mscp.plain'])
    expect(result.primary.map((primaryRule) => primaryRule.groupKey)).toEqual(['mscp', 'mscp'])
    expect(result.anchorIds).toEqual(['ism.e8_control'])
  })

  it('does not seed rules of unchosen frameworks that carry a chosen benchmark', () => {
    const rowsById = rowsOf([
      row('mscp.moderate', { status: 'automated', benchmarks: ['800-53r5_moderate'] }),
      row('mscp.moderate_mapped', { status: 'automated', benchmarks: ['800-53r5_moderate'] }),
      row('nist_800_53.ac_1', { status: 'manual', benchmarks: ['800-53r5_moderate'] }),
    ])
    const byRule: ByRule = new Map()
    supports(byRule, 'mscp.moderate_mapped', 'nist_800_53.ac_1')
    const result = resolveScope(scopeInput({ rowsById, byRule, frameworks: ['nist_800_53'], benchmarks: ['800-53r5_moderate'] }))
    expect(ruleIds([...result.primary, ...result.linked])).toEqual(['mscp.moderate_mapped'])
    expect(scopedRule(result.primary, 'mscp.moderate_mapped')).toMatchObject({
      groupKey: 'nist_800_53|800-53r5_moderate',
      groupKeys: ['nist_800_53|800-53r5_moderate'],
      isSeed: false,
    })
  })

  it('lists every primary group a rule qualifies for, strongest first', () => {
    const rowsById = rowsOf([row('mscp.plain', { status: 'automated' }), row('ism.e8_control', { status: 'manual', benchmarks: ['e8_ml1'] })])
    const byRule: ByRule = new Map()
    supports(byRule, 'mscp.plain', 'ism.e8_control')
    const result = resolveScope(scopeInput({ rowsById, byRule, frameworks: ['ism', 'mscp'], benchmarks: ['e8_ml1'] }))
    expect(scopedRule(result.primary, 'mscp.plain')).toMatchObject({ groupKey: 'mscp', groupKeys: ['mscp', 'ism|e8_ml1'], isSeed: true })
  })

  it('counts automatable controls only when a supporter is included', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('ism.unsupported_control', row('ism.unsupported_control', { status: 'manual', benchmarks: ['e8_ml1'] }))

    const everything = resolveScope(scopeInput({ rowsById, byRule }))
    expect(everything.anchorIds).toEqual(['ism.anchor', 'ism.deep_anchor', 'ism.unsupported_control'])
    expect(everything.automatableControlIds).toEqual(['ism.anchor', 'ism.deep_anchor'])
    expect(everything.counts.automatableControls).toBe(2)

    const supporterExcluded = resolveScope(scopeInput({ rowsById, byRule, ruleOverrides: { 'macos:mscp.supporter': 'exclude' } }))
    expect(supporterExcluded.automatableControlIds).toEqual(['ism.deep_anchor'])

    const nothingIncluded = resolveScope(
      scopeInput({ rowsById, byRule, ruleOverrides: { 'macos:mscp.supporter': 'exclude' }, disabledLinkedGroups: ['nist_800_53'] }),
    )
    expect(nothingIncluded.automatableControlIds).toEqual([])
    expect(nothingIncluded.counts.automatableControls).toBe(0)
  })

  it('pulls direct supporters of manual anchors into the anchor\'s group', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    expect(result.anchorIds).toEqual(['ism.anchor', 'ism.deep_anchor'])
    const supporter = scopedRule(result.primary, 'mscp.supporter')
    expect(supporter).toMatchObject({ placement: 'primary', groupKey: 'ism|e8_ml1', groupKeys: ['ism|e8_ml1'], viaRelated: false, isSeed: false, included: true })
    expect(supporter.supports).toHaveLength(1)
    expect(supporter.supports[0].controlId).toBe('ism.anchor')
    expect(supporter.supports[0].path.map((hop) => [hop.fromRuleId, hop.step, hop.toRuleId])).toEqual([['mscp.supporter', 'supports', 'ism.anchor']])
    expect(ruleIds(result.primary)).not.toContain('mscp.no_check')
  })

  it('groups deeper supporters under the linking framework', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    const deep = scopedRule(result.linked, 'mscp.deep')
    expect(deep).toMatchObject({ placement: 'linked', groupKey: 'nist_800_53', groupKeys: [], viaRelated: false, isSeed: false, included: true })
    expect(deep.supports[0].controlId).toBe('ism.deep_anchor')
    expect(deep.supports[0].path.map((hop) => [hop.fromRuleId, hop.toRuleId])).toEqual([
      ['mscp.deep', 'nist_800_53.control'],
      ['nist_800_53.control', 'ism.deep_anchor'],
    ])
    expect(result.linkedGroups).toEqual([{ groupKey: 'nist_800_53', enabled: true, ruleCount: 1, linkingControlIds: ['nist_800_53.control'] }])
    expect(result.counts).toEqual({ primary: 2, linked: 1, related: 0, automatableControls: 2, total: 3 })
  })

  it('places a rule reached directly and through a linked framework once, as primary', () => {
    const { rowsById, byRule } = frameworkFixture()
    supports(byRule, 'mscp.deep', 'ism.anchor')
    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(ruleIds(result.linked)).not.toContain('mscp.deep')
    const deep = scopedRule(result.primary, 'mscp.deep')
    expect(deep.groupKey).toBe('ism|e8_ml1')
    expect(deep.supports.map((supported) => [supported.controlId, supported.path.length])).toEqual([
      ['ism.anchor', 1],
      ['ism.deep_anchor', 2],
    ])
    expect(result.linkedGroups).toEqual([])
    expect([...result.primary, ...result.linked].filter((candidate) => candidate.ruleId === 'mscp.deep')).toHaveLength(1)
  })

  it('switching a linked group off excludes its rules but keeps them listed', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), disabledLinkedGroups: ['nist_800_53'] }))
    expect(scopedRule(result.linked, 'mscp.deep').included).toBe(false)
    expect(result.linkedGroups).toEqual([{ groupKey: 'nist_800_53', enabled: false, ruleCount: 1, linkingControlIds: ['nist_800_53.control'] }])
    expect(result.counts).toEqual({ primary: 2, linked: 0, related: 0, automatableControls: 1, total: 2 })
  })

  it('keeps rule overrides while a linked group is switched off', () => {
    const result = resolveScope(
      scopeInput({ ...frameworkFixture(), disabledLinkedGroups: ['nist_800_53'], ruleOverrides: { 'macos:mscp.deep': 'include', 'macos:mscp.direct': 'exclude' } }),
    )
    expect(scopedRule(result.linked, 'mscp.deep').included).toBe(true)
    expect(scopedRule(result.primary, 'mscp.direct').included).toBe(false)
    expect(result.counts).toEqual({ primary: 1, linked: 1, related: 0, automatableControls: 2, total: 2 })
  })

  it('follows related only when asked', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('mscp.related_only', row('mscp.related_only', { status: 'automated' }))
    related(byRule, 'mscp.related_only', 'ism.anchor')

    const withoutRelated = resolveScope(scopeInput({ rowsById, byRule }))
    expect(ruleIds([...withoutRelated.primary, ...withoutRelated.linked])).not.toContain('mscp.related_only')

    const withRelated = resolveScope(scopeInput({ rowsById, byRule, followRelated: true }))
    const relatedRule = scopedRule(withRelated.primary, 'mscp.related_only')
    expect(relatedRule).toMatchObject({ viaRelated: true, groupKey: 'ism|e8_ml1', included: true })
    expect(relatedRule.supports[0].path.map((hop) => [hop.fromRuleId, hop.step, hop.toRuleId])).toEqual([['mscp.related_only', 'related', 'ism.anchor']])
    expect(withRelated.counts.related).toBe(1)
    expect(withRelated.counts.primary).toBe(3)
  })

  it('reports automated seeds no chosen output can generate', () => {
    const result = withWindowsOutputsRemoved(() => resolveScope(scopeInput({ ...frameworkFixture(), platforms: ['windows'], outputs: ['compliance'] })))
    expect(result.cannotGenerate).toEqual([
      {
        ruleId: 'lockdown_cis_windows11.windows_check',
        reason: 'No generator for Compliance policies on Windows yet',
        groupKey: 'lockdown_cis_windows11|e8_ml1',
        platformIds: ['windows'],
      },
    ])
    expect(ruleIds(result.primary)).toEqual([])
  })

  it('names every chosen output in the cannot-generate reason', () => {
    const result = withWindowsOutputsRemoved(() =>
      resolveScope(scopeInput({ ...frameworkFixture(), platforms: ['windows'], outputs: ['compliance', 'configuration', 'remediation'] })),
    )
    expect(result.cannotGenerate[0].reason).toBe(
      'No generator for Compliance policies, Configuration profiles or Remediation scripts on Windows yet',
    )
  })

  it('ignores rows from other platforms', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    const everyRuleId = [
      ...ruleIds(result.primary),
      ...ruleIds(result.linked),
      ...result.anchorIds,
      ...result.cannotGenerate.map((unsupported) => unsupported.ruleId),
    ]
    expect(everyRuleId.filter((ruleId) => ruleId.startsWith('lockdown_cis_windows11.'))).toEqual([])
  })

  it('anchors only manual seeds without a target or on the chosen platform', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('cac_cis_rhel9.linux_manual', row('cac_cis_rhel9.linux_manual', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: ['Linux'] }))
    const frameworks = ['mscp', 'ism', 'cac_cis_rhel9']
    rowsById.set('mscp.linux_supporter', row('mscp.linux_supporter', { status: 'automated' }))
    supports(byRule, 'mscp.linux_supporter', 'cac_cis_rhel9.linux_manual')
    rowsById.set('mscp.manual_on_platform', row('mscp.manual_on_platform', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: ['macOS'] }))

    const result = resolveScope(scopeInput({ rowsById, byRule, frameworks }))
    expect(result.anchorIds).toEqual(['ism.anchor', 'ism.deep_anchor', 'mscp.manual_on_platform'])
    expect(ruleIds([...result.primary, ...result.linked])).not.toContain('mscp.linux_supporter')
  })

  it('treats the data layer placeholder target of a framework control as no target', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('ism.placeholder_target', row('ism.placeholder_target', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: [NO_TARGET_KEY] }))
    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(result.anchorIds).toContain('ism.placeholder_target')
  })

  it('skips a deeper supporter whose linking rule is missing from the rows', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.delete('nist_800_53.control')
    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(ruleIds(result.linked)).toEqual([])
    expect(result.linkedGroups).toEqual([])
  })

  it('selected mode uses the selection as seeds', () => {
    const result = resolveScope(
      scopeInput({
        ...frameworkFixture(),
        mode: 'selected',
        frameworks: [],
        benchmarks: [],
        selectedRuleIds: new Set(['mscp.supporter', 'ism.deep_anchor']),
      }),
    )
    expect(result.anchorIds).toEqual(['ism.deep_anchor'])
    expect(scopedRule(result.primary, 'mscp.supporter')).toMatchObject({ groupKey: SELECTED_RULES_GROUP, groupKeys: [SELECTED_RULES_GROUP], supports: [], included: true })
    expect(scopedRule(result.linked, 'mscp.deep')).toMatchObject({ groupKey: 'nist_800_53', included: true })
    expect(ruleIds(result.primary)).not.toContain('mscp.direct')
    expect(result.counts).toEqual({ primary: 1, linked: 1, related: 0, automatableControls: 1, total: 2 })
  })

  it('places direct supporters of a selected manual rule under the selection group', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), mode: 'selected', frameworks: [], benchmarks: [], selectedRuleIds: new Set(['ism.anchor']) }))
    expect(scopedRule(result.primary, 'mscp.supporter').groupKey).toBe(SELECTED_RULES_GROUP)
  })
})

describe('resolveScope over several platforms', () => {
  const MACOS_ONLY = applicabilityOfVersions({ 'macOS 27.0': [] })
  const WINDOWS_ONLY = applicabilityOfVersions({ 'Windows 11': [] })
  const ON_BOTH = applicabilityOfVersions({ 'macOS 27.0': [], 'Windows 11': [] })

  // acme.m1 is on macOS, acme.w1 on Windows, acme.b1 on both; ism.a1 is an untargeted manual control m1 and w1 support.
  function platformsFixture() {
    const rowsById = rowsOf([
      row('acme.m1', { status: 'automated', applicability: MACOS_ONLY, checkTypes: ['bash'] }),
      row('acme.w1', { status: 'automated', applicability: WINDOWS_ONLY, checkTypes: ['powershell'], remediationTypes: ['powershell'] }),
      row('acme.b1', { status: 'automated', applicability: ON_BOTH, checkTypes: ['bash', 'powershell'] }),
      row('ism.a1', { status: 'manual' }),
    ])
    const byRule: ByRule = new Map()
    supports(byRule, 'acme.m1', 'ism.a1')
    supports(byRule, 'acme.w1', 'ism.a1')
    return { rowsById, byRule }
  }

  it('takes a rule that is on any chosen platform', () => {
    const both = resolveScope(scopeInput({ ...platformsFixture(), platforms: ['macos', 'windows'], frameworks: ['acme'], benchmarks: [] }))
    expect(ruleIds(both.primary)).toEqual(['acme.b1', 'acme.m1', 'acme.w1'])
    const windowsOnly = resolveScope(scopeInput({ ...platformsFixture(), platforms: ['windows'], frameworks: ['acme'], benchmarks: [] }))
    expect(ruleIds(windowsOnly.primary)).toEqual(['acme.b1', 'acme.w1'])
  })

  it('lists a rule on two platforms once, with an inclusion per platform', () => {
    const result = resolveScope(
      scopeInput({
        ...platformsFixture(),
        platforms: ['macos', 'windows'],
        frameworks: ['acme'],
        benchmarks: [],
        ruleOverrides: { 'macos:acme.b1': 'exclude' },
      }),
    )
    expect([...result.primary, ...result.linked].filter((candidate) => candidate.ruleId === 'acme.b1')).toHaveLength(1)
    const onBoth = scopedRule(result.primary, 'acme.b1')
    expect(onBoth.platforms.map((entry) => entry.platformId)).toEqual(['macos', 'windows'])
    expect(onBoth.platforms[0].included).toBe(false)
    expect(onBoth.platforms[1].included).toBe(true)
    expect(onBoth.included).toBe(true)
    expect(result.counts.total).toBe(3)
  })

  it('leaves a rule out when it is excluded on every platform', () => {
    const result = resolveScope(
      scopeInput({
        ...platformsFixture(),
        platforms: ['macos', 'windows'],
        frameworks: ['acme'],
        benchmarks: [],
        ruleOverrides: { 'macos:acme.b1': 'exclude', 'windows:acme.b1': 'exclude' },
      }),
    )
    expect(scopedRule(result.primary, 'acme.b1').included).toBe(false)
    expect(result.counts.total).toBe(2)
  })

  it('works out the outputs each platform can build for a rule', () => {
    const result = resolveScope(
      scopeInput({ ...platformsFixture(), platforms: ['macos', 'windows'], outputs: ['compliance', 'remediation'], frameworks: ['acme'], benchmarks: [] }),
    )
    expect(scopedRule(result.primary, 'acme.m1').platforms).toEqual([{ platformId: 'macos', outputs: ['compliance'], included: true }])
    expect(scopedRule(result.primary, 'acme.w1').platforms).toEqual([{ platformId: 'windows', outputs: ['compliance', 'remediation'], included: true }])
    expect(scopedRule(result.primary, 'acme.w1').outputs).toEqual(['compliance', 'remediation'])
    expect(result.cannotGenerate.map((unsupported) => unsupported.ruleId)).not.toContain('acme.m1')
  })

  it('names only the platforms a rule is on when nothing can build it', () => {
    const result = withWindowsOutputsRemoved(() =>
      resolveScope(scopeInput({ ...platformsFixture(), platforms: ['macos', 'windows'], frameworks: ['acme'], benchmarks: [] })),
    )
    expect(result.cannotGenerate).toEqual([
      { ruleId: 'acme.w1', reason: 'No generator for Compliance policies on Windows yet', groupKey: 'acme', platformIds: ['windows'] },
    ])
    expect(scopedRule(result.primary, 'acme.b1').platforms.map((entry) => entry.platformId)).toEqual(['macos'])
  })

  it('shares a manual control between platforms', () => {
    const result = resolveScope(scopeInput({ ...platformsFixture(), platforms: ['macos', 'windows'], frameworks: ['ism'], benchmarks: [] }))
    expect(result.anchorIds).toEqual(['ism.a1'])
    expect(scopedRule(result.primary, 'acme.m1').supports.map((support) => support.controlId)).toEqual(['ism.a1'])
    expect(scopedRule(result.primary, 'acme.w1').supports.map((support) => support.controlId)).toEqual(['ism.a1'])
  })

  it('counts the rules a framework brings on every chosen platform', () => {
    const rowsById = rowsOf([
      ...['one', 'two', 'three'].map((name) => row(`acme.mac_${name}`, { status: 'automated', applicability: MACOS_ONLY })),
      ...['one', 'two', 'three', 'four'].map((name) =>
        row(`acme.win_${name}`, { status: 'automated', applicability: WINDOWS_ONLY, checkTypes: ['powershell'] }),
      ),
    ])
    const countInput = {
      outputs: ['compliance'] as const,
      platforms: ['macos', 'windows'] as const,
      selectedRuleIds: new Set<string>(),
      followRelated: false,
      disabledLinkedGroups: [],
      ruleOverrides: {},
      rowsById,
      byRule: new Map(),
    }
    expect(frameworkRuleCount(countInput, 'acme')).toBe(7)
  })
})

describe('frameworkRuleCount and benchmarkRuleCount', () => {
  const { rowsById, byRule } = frameworkFixture()
  rowsById.set('mscp.other_benchmark', row('mscp.other_benchmark', { status: 'automated', benchmarks: ['cis_lvl1'] }))
  const baseInput = {
    outputs: ['compliance'] as const,
    platforms: ['macos'] as const,
    selectedRuleIds: new Set<string>(),
    followRelated: false,
    disabledLinkedGroups: [],
    ruleOverrides: {},
    rowsById,
    byRule,
  }

  it('counts the included rules one whole framework resolves to', () => {
    expect(frameworkRuleCount(baseInput, 'mscp')).toBe(4)
    expect(frameworkRuleCount(baseInput, 'ism')).toBe(2)
    expect(frameworkRuleCount({ ...baseInput, disabledLinkedGroups: ['nist_800_53'] }, 'ism')).toBe(1)
    expect(frameworkRuleCount({ ...baseInput, platforms: ['windows'] as const }, 'mscp')).toBe(0)
  })

  it('counts the included rules one benchmark of a framework resolves to', () => {
    expect(benchmarkRuleCount(baseInput, 'mscp', 'e8_ml1')).toBe(1)
    expect(benchmarkRuleCount(baseInput, 'mscp', 'cis_lvl1')).toBe(1)
    expect(benchmarkRuleCount(baseInput, 'ism', 'e8_ml1')).toBe(2)
  })

  it('counts 0 for a benchmark the framework does not carry', () => {
    expect(benchmarkRuleCount(baseInput, 'ism', 'cis_lvl1')).toBe(0)
    expect(benchmarkRuleCount(baseInput, 'mscp', 'unknown_benchmark')).toBe(0)
  })
})

describe('groupKeyParts', () => {
  it('splits a narrowed group key into its framework and benchmark', () => {
    expect(groupKeyParts('ism|e8_ml1')).toEqual({ framework: 'ism', benchmark: 'e8_ml1' })
  })

  it('reads a whole-framework group key as having no benchmark', () => {
    expect(groupKeyParts('mscp')).toEqual({ framework: 'mscp', benchmark: null })
  })
})

describe('coverageBreakdown', () => {
  // ism.e8_control is supported straight by mscp.plain; ism.deep_control through nist_800_53.control by mscp.deep.
  function breakdownFixture() {
    const rowsById = rowsOf([
      row('mscp.cis', { status: 'automated', benchmarks: ['cis_lvl1'] }),
      row('mscp.plain', { status: 'automated' }),
      row('mscp.deep', { status: 'automated' }),
      row('ism.e8_control', { status: 'manual', benchmarks: ['e8_ml1'] }),
      row('ism.deep_control', { status: 'manual', benchmarks: ['e8_ml1'] }),
      row('nist_800_53.control', { status: 'manual' }),
    ])
    const byRule: ByRule = new Map()
    supports(byRule, 'mscp.plain', 'ism.e8_control')
    supports(byRule, 'nist_800_53.control', 'ism.deep_control')
    supports(byRule, 'mscp.deep', 'nist_800_53.control')
    return { rowsById, byRule }
  }

  function expectRowsAddUpToTotal(scope: ReturnType<typeof resolveScope>) {
    const breakdown = coverageBreakdown(scope)
    const groupSum = breakdown.byGroup.reduce((sum, group) => sum + group.count, 0)
    const linkedSum = breakdown.linkedByGroup.reduce((sum, group) => sum + group.count, 0)
    expect(groupSum - breakdown.overlap).toBe(breakdown.direct)
    expect(groupSum - breakdown.overlap + linkedSum).toBe(scope.counts.total)
    expect(breakdown.direct + breakdown.linked).toBe(scope.counts.total)
  }

  it('breakdown rows add up to the total with overlap', () => {
    const scope = resolveScope(scopeInput({ ...breakdownFixture(), frameworks: ['mscp', 'ism'], benchmarks: ['e8_ml1'] }))
    expect(coverageBreakdown(scope)).toEqual({
      byGroup: [
        { groupKey: 'mscp', count: 3 },
        { groupKey: 'ism|e8_ml1', count: 1 },
      ],
      linkedByGroup: [],
      overlap: 1,
      direct: 3,
      linked: 0,
      related: 0,
      automatableControls: 2,
    })
    expectRowsAddUpToTotal(scope)
  })

  it('breakdown rows add up to the total with a linked framework', () => {
    const scope = resolveScope(scopeInput({ ...breakdownFixture(), frameworks: ['mscp', 'ism'], benchmarks: ['cis_lvl1', 'e8_ml1'] }))
    expect(coverageBreakdown(scope)).toEqual({
      byGroup: [
        { groupKey: 'mscp|cis_lvl1', count: 1 },
        { groupKey: 'ism|e8_ml1', count: 1 },
      ],
      linkedByGroup: [{ groupKey: 'nist_800_53', count: 1 }],
      overlap: 0,
      direct: 2,
      linked: 1,
      related: 0,
      automatableControls: 2,
    })
    expectRowsAddUpToTotal(scope)
  })

  it('counts only included rules in each group', () => {
    const scope = resolveScope(
      scopeInput({ ...breakdownFixture(), frameworks: ['mscp', 'ism'], benchmarks: ['e8_ml1'], ruleOverrides: { 'macos:mscp.plain': 'exclude' } }),
    )
    expect(coverageBreakdown(scope)).toMatchObject({
      byGroup: [
        { groupKey: 'mscp', count: 2 },
        { groupKey: 'ism|e8_ml1', count: 0 },
      ],
      overlap: 0,
      direct: 2,
    })
    expectRowsAddUpToTotal(scope)
  })
})

describe('overrideForInclusion', () => {
  const { rowsById, byRule } = frameworkFixture()
  const scope = resolveScope(scopeInput({ rowsById, byRule }))
  const primaryRule = scopedRule(scope.primary, 'mscp.direct')
  const linkedRule = scopedRule(scope.linked, 'mscp.deep')

  it('stores an exclude only for a rule its switch would include', () => {
    expect(overrideForInclusion(primaryRule, false, [])).toBe('exclude')
    expect(overrideForInclusion(primaryRule, true, [])).toBeNull()
  })

  it('stores an include for a rule of a linked framework that is switched off', () => {
    expect(overrideForInclusion(linkedRule, true, ['nist_800_53'])).toBe('include')
    expect(overrideForInclusion(linkedRule, false, ['nist_800_53'])).toBeNull()
  })
})

describe('scopedRuleRelation', () => {
  const { rowsById, byRule } = frameworkFixture()
  const scope = resolveScope(scopeInput({ rowsById, byRule }))

  it('says nothing for a rule that carries the framework itself', () => {
    expect(scopedRuleRelation(scopedRule(scope.primary, 'mscp.direct'))).toBeNull()
  })

  it('names the controls a direct supporter supports', () => {
    expect(scopedRuleRelation(scopedRule(scope.primary, 'mscp.supporter'))).toBe('supports anchor')
  })

  it('spells out the chain for a linked rule', () => {
    expect(scopedRuleRelation(scopedRule(scope.linked, 'mscp.deep'))).toBe('linked via control, which supports deep_anchor')
  })
})

describe('scopeRuleKeysOf', () => {
  it('lists a key for every chosen platform of every scoped rule and of every rule that cannot be generated', () => {
    const scope = {
      primary: [
        {
          ruleId: 'mscp.a',
          platforms: [
            { platformId: 'macos', outputs: ['compliance'], included: true },
            { platformId: 'windows', outputs: ['compliance'], included: false },
          ],
        },
      ],
      linked: [{ ruleId: 'lockdown.b', platforms: [{ platformId: 'windows', outputs: ['compliance'], included: true }] }],
      cannotGenerate: [{ ruleId: 'mscp.c', reason: 'x', groupKey: 'g', platformIds: ['macos', 'windows'] }],
    } as unknown as ScopeResult

    expect([...scopeRuleKeysOf(scope)].sort()).toEqual(
      ['macos:mscp.a', 'windows:mscp.a', 'windows:lockdown.b', 'macos:mscp.c', 'windows:mscp.c'].sort(),
    )
  })

  it('is empty without a scope', () => {
    expect(scopeRuleKeysOf(null).size).toBe(0)
  })
})
