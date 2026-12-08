import { describe, expect, it } from 'vitest'
import type { RuleRow } from '../../types/rule-row'
import { NO_TARGET_KEY } from '../applicability'
import type { MappedRule } from '../mappingIndex'
import {
  SELECTED_RULES_GROUP,
  frameworkRuleCount,
  overrideForInclusion,
  resolveScope,
  scopedRuleRelation,
  type ScopeInput,
  type ScopedRule,
} from './scope'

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
}

function row(ruleId: string, options: RowOptions): RuleRow {
  return {
    ref: { id: ruleId, path: `${ruleId}.json` },
    title: ruleId,
    targetKeys: options.targetKeys ?? [],
    section: 's',
    sectionPath: ['s'],
    sourceName: ruleId.slice(0, ruleId.indexOf('.')),
    releaseTag: 'r1',
    assessment: options.status === 'automated' ? { status: 'automated', manual_reason: null } : { status: 'manual', manual_reason: 'no_check' },
    architecture: null,
    applicability: [],
    scopeKeys: [],
    benchmarks: options.benchmarks ?? [],
    tags: [],
    hasOdv: false,
    checkTypes: options.checkTypes ?? (options.status === 'automated' ? ['bash'] : []),
    remediationTypes: [],
  }
}

function rowsOf(rows: RuleRow[]): Map<string, RuleRow> {
  return new Map(rows.map((ruleRow) => [ruleRow.ref.id, ruleRow]))
}

function scopeInput(overrides: Partial<ScopeInput> & Pick<ScopeInput, 'rowsById' | 'byRule'>): ScopeInput {
  return {
    outputs: ['compliance'],
    platform: 'macos',
    mode: 'frameworks',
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
    expect(direct).toMatchObject({ placement: 'primary', groupKey: 'e8_ml1', viaRelated: false, isSeed: true, supports: [], outputs: ['compliance'], included: true })
  })

  it('groups a seed under the first chosen benchmark it carries', () => {
    const rowsById = rowsOf([row('mscp.both', { status: 'automated', benchmarks: ['cis_lvl1', 'e8_ml1'] })])
    const result = resolveScope(scopeInput({ rowsById, byRule: new Map(), benchmarks: ['e8_ml1', 'cis_lvl1'] }))
    expect(scopedRule(result.primary, 'mscp.both').groupKey).toBe('e8_ml1')
  })

  it('pulls direct supporters of manual anchors into the anchor\'s group', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    expect(result.manualAnchorIds).toEqual(['ism.anchor', 'ism.deep_anchor'])
    const supporter = scopedRule(result.primary, 'mscp.supporter')
    expect(supporter).toMatchObject({ placement: 'primary', groupKey: 'e8_ml1', viaRelated: false, isSeed: false, included: true })
    expect(supporter.supports).toHaveLength(1)
    expect(supporter.supports[0].controlId).toBe('ism.anchor')
    expect(supporter.supports[0].path.map((hop) => [hop.fromRuleId, hop.step, hop.toRuleId])).toEqual([['mscp.supporter', 'supports', 'ism.anchor']])
    expect(ruleIds(result.primary)).not.toContain('mscp.no_check')
  })

  it('groups deeper supporters under the linking framework', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    const deep = scopedRule(result.linked, 'mscp.deep')
    expect(deep).toMatchObject({ placement: 'linked', groupKey: 'nist_800_53', viaRelated: false, isSeed: false, included: true })
    expect(deep.supports[0].controlId).toBe('ism.deep_anchor')
    expect(deep.supports[0].path.map((hop) => [hop.fromRuleId, hop.toRuleId])).toEqual([
      ['mscp.deep', 'nist_800_53.control'],
      ['nist_800_53.control', 'ism.deep_anchor'],
    ])
    expect(result.linkedGroups).toEqual([{ groupKey: 'nist_800_53', enabled: true, ruleCount: 1, linkingControlIds: ['nist_800_53.control'] }])
    expect(result.counts).toEqual({ primary: 2, linked: 1, related: 0, manual: 2, total: 3 })
  })

  it('places a rule reached directly and through a linked framework once, as primary', () => {
    const { rowsById, byRule } = frameworkFixture()
    supports(byRule, 'mscp.deep', 'ism.anchor')
    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(ruleIds(result.linked)).not.toContain('mscp.deep')
    const deep = scopedRule(result.primary, 'mscp.deep')
    expect(deep.groupKey).toBe('e8_ml1')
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
    expect(result.counts).toEqual({ primary: 2, linked: 0, related: 0, manual: 2, total: 2 })
  })

  it('keeps rule overrides while a linked group is switched off', () => {
    const result = resolveScope(
      scopeInput({ ...frameworkFixture(), disabledLinkedGroups: ['nist_800_53'], ruleOverrides: { 'mscp.deep': 'include', 'mscp.direct': 'exclude' } }),
    )
    expect(scopedRule(result.linked, 'mscp.deep').included).toBe(true)
    expect(scopedRule(result.primary, 'mscp.direct').included).toBe(false)
    expect(result.counts).toEqual({ primary: 1, linked: 1, related: 0, manual: 2, total: 2 })
  })

  it('follows related only when asked', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('mscp.related_only', row('mscp.related_only', { status: 'automated' }))
    related(byRule, 'mscp.related_only', 'ism.anchor')

    const withoutRelated = resolveScope(scopeInput({ rowsById, byRule }))
    expect(ruleIds([...withoutRelated.primary, ...withoutRelated.linked])).not.toContain('mscp.related_only')

    const withRelated = resolveScope(scopeInput({ rowsById, byRule, followRelated: true }))
    const relatedRule = scopedRule(withRelated.primary, 'mscp.related_only')
    expect(relatedRule).toMatchObject({ viaRelated: true, groupKey: 'e8_ml1', included: true })
    expect(relatedRule.supports[0].path.map((hop) => [hop.fromRuleId, hop.step, hop.toRuleId])).toEqual([['mscp.related_only', 'related', 'ism.anchor']])
    expect(withRelated.counts.related).toBe(1)
    expect(withRelated.counts.primary).toBe(3)
  })

  it('reports automated seeds no chosen output can generate', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), platform: 'windows', outputs: ['compliance'] }))
    expect(result.cannotGenerate).toEqual([
      { ruleId: 'lockdown_cis_windows11.windows_check', reason: 'No generator for Compliance policies on Windows 11 yet' },
    ])
    expect(ruleIds(result.primary)).toEqual([])
  })

  it('names every chosen output in the cannot-generate reason', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), platform: 'windows', outputs: ['compliance', 'configuration', 'remediation'] }))
    expect(result.cannotGenerate[0].reason).toBe(
      'No generator for Compliance policies, Configuration profiles or Remediation scripts on Windows 11 yet',
    )
  })

  it('ignores rows from other platforms', () => {
    const result = resolveScope(scopeInput(frameworkFixture()))
    const everyRuleId = [
      ...ruleIds(result.primary),
      ...ruleIds(result.linked),
      ...result.manualAnchorIds,
      ...result.cannotGenerate.map((unsupported) => unsupported.ruleId),
    ]
    expect(everyRuleId.filter((ruleId) => ruleId.startsWith('lockdown_cis_windows11.'))).toEqual([])
  })

  it('anchors only manual seeds without a target or on the chosen platform', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('cac_cis_rhel9.linux_manual', row('cac_cis_rhel9.linux_manual', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: ['Linux'] }))
    rowsById.set('mscp.linux_supporter', row('mscp.linux_supporter', { status: 'automated' }))
    supports(byRule, 'mscp.linux_supporter', 'cac_cis_rhel9.linux_manual')
    rowsById.set('mscp.manual_on_platform', row('mscp.manual_on_platform', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: ['macOS'] }))

    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(result.manualAnchorIds).toEqual(['ism.anchor', 'ism.deep_anchor', 'mscp.manual_on_platform'])
    expect(ruleIds([...result.primary, ...result.linked])).not.toContain('mscp.linux_supporter')
  })

  it('treats the data layer placeholder target of a framework control as no target', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('ism.placeholder_target', row('ism.placeholder_target', { status: 'manual', benchmarks: ['e8_ml1'], targetKeys: [NO_TARGET_KEY] }))
    const result = resolveScope(scopeInput({ rowsById, byRule }))
    expect(result.manualAnchorIds).toContain('ism.placeholder_target')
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
        benchmarks: [],
        selectedRuleIds: new Set(['mscp.supporter', 'ism.deep_anchor']),
      }),
    )
    expect(result.manualAnchorIds).toEqual(['ism.deep_anchor'])
    expect(scopedRule(result.primary, 'mscp.supporter')).toMatchObject({ groupKey: SELECTED_RULES_GROUP, supports: [], included: true })
    expect(scopedRule(result.linked, 'mscp.deep')).toMatchObject({ groupKey: 'nist_800_53', included: true })
    expect(ruleIds(result.primary)).not.toContain('mscp.direct')
    expect(result.counts).toEqual({ primary: 1, linked: 1, related: 0, manual: 1, total: 2 })
  })

  it('places direct supporters of a selected manual rule under the selection group', () => {
    const result = resolveScope(scopeInput({ ...frameworkFixture(), mode: 'selected', benchmarks: [], selectedRuleIds: new Set(['ism.anchor']) }))
    expect(scopedRule(result.primary, 'mscp.supporter').groupKey).toBe(SELECTED_RULES_GROUP)
  })
})

describe('frameworkRuleCount', () => {
  it('counts the included rules one benchmark resolves to', () => {
    const { rowsById, byRule } = frameworkFixture()
    rowsById.set('mscp.other_framework', row('mscp.other_framework', { status: 'automated', benchmarks: ['cis_lvl1'] }))
    const baseInput = {
      outputs: ['compliance'] as const,
      platform: 'macos' as const,
      selectedRuleIds: new Set<string>(),
      followRelated: false,
      disabledLinkedGroups: [],
      ruleOverrides: {},
      rowsById,
      byRule,
    }
    expect(frameworkRuleCount(baseInput, 'e8_ml1')).toBe(3)
    expect(frameworkRuleCount(baseInput, 'cis_lvl1')).toBe(1)
    expect(frameworkRuleCount({ ...baseInput, disabledLinkedGroups: ['nist_800_53'] }, 'e8_ml1')).toBe(2)
    expect(frameworkRuleCount({ ...baseInput, platform: 'windows' }, 'e8_ml1')).toBe(0)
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
