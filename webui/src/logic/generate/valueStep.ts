import type { Odv, Rule } from '../../types/library'
import type { VocabularyIndex } from '../vocabulary'
import { canonicalOdvValue, odvQuickPicks, odvSubstitutionMode, prepareOdvValue, resolveOdvValue } from '../odv'
import type { PlatformGroup } from '../platformGroups'
import type { OdvValues, OrgDefinedValue, RuleRef, SelectionMap } from '../selectionEntry'
import type { RuleOverride } from './scope'

export type OdvStatus = 'needed' | 'default' | 'set'

export interface ValueRuleEntry {
  ruleId: string
  status: OdvStatus
  odvStatuses: { name: string; status: OdvStatus }[]
}

export interface BenchmarkFillEntry {
  ref: RuleRef
  name: string
  value: OrgDefinedValue
}

function ruleStatus(odvStatuses: readonly { status: OdvStatus }[]): OdvStatus {
  if (odvStatuses.some((odvStatus) => odvStatus.status === 'needed')) return 'needed'
  if (odvStatuses.some((odvStatus) => odvStatus.status === 'set')) return 'set'
  return 'default'
}

// The same decision the generator makes, so a rule the review flags as needing a value is
// always needed here too: a missing or invalid value is needed, even when a default exists.
function odvStatus(rule: Rule, odv: Odv, storedValues: OdvValues, platform?: PlatformGroup): OdvStatus {
  const resolution = resolveOdvValue(rule, odv, storedValues, platform)
  if (resolution.kind !== 'usable') return 'needed'
  return resolution.source === 'stored' && !matchesRecommended(odv, resolution.value) ? 'set' : 'default'
}

function sameValue(odv: Odv, left: OrgDefinedValue, right: OrgDefinedValue): boolean {
  return canonicalOdvValue(odv, left) === canonicalOdvValue(odv, right)
}

function matchesRecommended(odv: Odv, value: OrgDefinedValue): boolean {
  return odv.recommended !== undefined && odv.recommended !== null && sameValue(odv, odv.recommended, value)
}

const RECOMMENDED_PICK_LABEL = 'Recommended'
const BENCHMARK_LABEL_SEPARATOR = ', '

export type ValueLabelKind = 'default' | 'preset' | 'custom'

export interface ValueLabel {
  kind: ValueLabelKind
  label: string
}

export function valueLabel(odv: Odv, storedValue: OrgDefinedValue | null, vocabularyIndex: VocabularyIndex): ValueLabel {
  if (storedValue === null || matchesRecommended(odv, storedValue)) return { kind: 'default', label: 'Default' }
  const presetPick = odvQuickPicks(odv, vocabularyIndex)
    .filter((pick) => pick.label !== RECOMMENDED_PICK_LABEL)
    .find((pick) => sameValue(odv, pick.value, storedValue))
  // A value shared by several benchmarks is one chip whose label joins their names; the badge shows the first.
  return presetPick === undefined ? { kind: 'custom', label: 'Custom' } : { kind: 'preset', label: presetPick.label.split(BENCHMARK_LABEL_SEPARATOR)[0] }
}

const LABEL_KIND_PRIORITY: readonly ValueLabelKind[] = ['custom', 'preset', 'default']

export function ruleValueLabel(rule: Rule, storedValues: OdvValues, vocabularyIndex: VocabularyIndex): ValueLabel {
  const labels = rule.odvs.map((odv) => valueLabel(odv, Object.hasOwn(storedValues, odv.name) ? storedValues[odv.name] : null, vocabularyIndex))
  for (const kind of LABEL_KIND_PRIORITY) {
    const match = labels.find((label) => label.kind === kind)
    if (match !== undefined) return match
  }
  return { kind: 'default', label: 'Default' }
}

function isSetByUser(rule: Rule, odv: Odv, storedValues: OdvValues, platform?: PlatformGroup): boolean {
  const resolution = resolveOdvValue(rule, odv, storedValues, platform)
  return resolution.kind === 'usable' && resolution.source === 'stored'
}

// Each rule's values are checked on the platform it is generated for, the way that platform's generator will use them.
export function valueRuleEntries(
  rules: readonly Rule[],
  selections: SelectionMap,
  platformOfRule: (ruleId: string) => PlatformGroup | undefined,
): ValueRuleEntry[] {
  return rules.map((rule) => {
    const storedValues = selections[rule.id]?.odvValues ?? {}
    const platform = platformOfRule(rule.id)
    const odvStatuses = rule.odvs.map((odv) => ({ name: odv.name, status: odvStatus(rule, odv, storedValues, platform) }))
    return { ruleId: rule.id, status: ruleStatus(odvStatuses), odvStatuses }
  })
}

function isLeftOut(entry: ValueRuleEntry, ruleOverrides: Readonly<Record<string, RuleOverride>>): boolean {
  return ruleOverrides[entry.ruleId] === 'exclude'
}

// Rules that still need a value and will be generated once they have one; a rule left out of the download needs nothing.
export function neededEntries(entries: readonly ValueRuleEntry[], ruleOverrides: Readonly<Record<string, RuleOverride>>): ValueRuleEntry[] {
  return entries.filter((entry) => entry.status === 'needed' && !isLeftOut(entry, ruleOverrides))
}

export interface ValueCounts {
  needed: number
  set: number
  default: number
  leftOut: number
}

export function valueCounts(entries: readonly ValueRuleEntry[], ruleOverrides: Readonly<Record<string, RuleOverride>>): ValueCounts {
  const counts: ValueCounts = { needed: 0, set: 0, default: 0, leftOut: 0 }
  for (const entry of entries) {
    if (isLeftOut(entry, ruleOverrides)) counts.leftOut += 1
    else counts[entry.status] += 1
  }
  return counts
}

export function defaultValuesFilter(entries: readonly ValueRuleEntry[]): 'needed' | 'all' {
  return entries.some((entry) => entry.status === 'needed') ? 'needed' : 'all'
}

// Never overwrites a value the user set, nor touches a rule they left out of the download.
export function benchmarkFill(
  fetchedRules: readonly { ref: RuleRef; rule: Rule }[],
  benchmark: string,
  selections: SelectionMap,
  ruleOverrides: Readonly<Record<string, RuleOverride>>,
  platform?: PlatformGroup,
): BenchmarkFillEntry[] {
  const fill: BenchmarkFillEntry[] = []
  for (const { ref, rule } of fetchedRules) {
    if (ruleOverrides[rule.id] === 'exclude') continue
    const storedValues = selections[rule.id]?.odvValues ?? {}
    for (const odv of rule.odvs) {
      if (!Object.hasOwn(odv.by_benchmark, benchmark) || isSetByUser(rule, odv, storedValues, platform)) continue
      const preparation = prepareOdvValue(odv, odv.by_benchmark[benchmark], odvSubstitutionMode(rule, odv, platform), rule.id)
      if (preparation.valid) fill.push({ ref, name: odv.name, value: canonicalOdvValue(odv, preparation.value) })
    }
  }
  return fill
}
