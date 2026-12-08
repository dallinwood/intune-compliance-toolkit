import type { Odv, Rule } from '../../types/library'
import { canonicalOdvValue, effectiveOdvValue, odvSubstitutionMode, prepareOdvValue, validateOdvValue } from '../odv'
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

function isSetByUser(rule: Rule, odv: Odv, storedValues: OdvValues): boolean {
  const stored = Object.hasOwn(storedValues, odv.name) ? storedValues[odv.name] : null
  return stored !== null && validateOdvValue(odv, stored, odvSubstitutionMode(rule, odv), rule.id) === null
}

export function valueRuleEntries(rules: readonly Rule[], selections: SelectionMap): ValueRuleEntry[] {
  return rules.map((rule) => {
    const storedValues = selections[rule.id]?.odvValues ?? {}
    const odvStatuses = rule.odvs.map((odv): { name: string; status: OdvStatus } => {
      if (isSetByUser(rule, odv, storedValues)) return { name: odv.name, status: 'set' }
      return { name: odv.name, status: effectiveOdvValue(odv, null) === null ? 'needed' : 'default' }
    })
    return { ruleId: rule.id, status: ruleStatus(odvStatuses), odvStatuses }
  })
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
): BenchmarkFillEntry[] {
  const fill: BenchmarkFillEntry[] = []
  for (const { ref, rule } of fetchedRules) {
    if (ruleOverrides[rule.id] === 'exclude') continue
    const storedValues = selections[rule.id]?.odvValues ?? {}
    for (const odv of rule.odvs) {
      if (!Object.hasOwn(odv.by_benchmark, benchmark) || isSetByUser(rule, odv, storedValues)) continue
      const preparation = prepareOdvValue(odv, odv.by_benchmark[benchmark], odvSubstitutionMode(rule, odv), rule.id)
      if (preparation.valid) fill.push({ ref, name: odv.name, value: canonicalOdvValue(odv, preparation.value) })
    }
  }
  return fill
}
