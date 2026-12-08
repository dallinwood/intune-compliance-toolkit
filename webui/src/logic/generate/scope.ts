// Turns the Generate wizard's choices into the rules it shows and generates.
// Design: docs/superpowers/specs/2026-12-08-generate-wizard-design.md, "Rule resolution (pure logic)".

import type { RuleRow } from '../../types/rule-row'
import { NO_TARGET_KEY } from '../applicability'
import { compareText } from '../catalogIndex'
import { cachedSupporterPaths } from '../indirectMappings'
import type { MappedRule } from '../mappingIndex'
import { upstreamRuleId } from '../ruleDisplay'
import { hopVerb, reversedSupportPath, type SupportedControlPath } from '../supportingChecks'
import {
  GENERATE_OUTPUT_LABELS,
  isRowOnPlatform,
  platformById,
  type GenerateOutput,
  type GeneratePlatform,
  type GeneratePlatformId,
} from './platforms'
import { generatorFor } from './registry'

export const SELECTED_RULES_GROUP = 'selected-rules'

export type RuleOverride = 'include' | 'exclude'

export interface ScopeInput {
  outputs: readonly GenerateOutput[]
  platform: GeneratePlatformId
  mode: 'frameworks' | 'selected'
  benchmarks: readonly string[]
  selectedRuleIds: ReadonlySet<string>
  followRelated: boolean
  disabledLinkedGroups: readonly string[]
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  rowsById: ReadonlyMap<string, RuleRow>
  byRule: ReadonlyMap<string, MappedRule[]>
}

export interface ScopedRule {
  ruleId: string
  placement: 'primary' | 'linked'
  // A chosen benchmark or SELECTED_RULES_GROUP for primary rules; the linking framework's source name for linked rules.
  groupKey: string
  viaRelated: boolean
  // Hand-picked, or carrying a chosen benchmark: in the run for its own sake, so never a supporting check,
  // even when it also supports a manual anchor.
  isSeed: boolean
  // Every manual anchor the rule supports, each by its shortest path (supporter -> anchor).
  supports: SupportedControlPath[]
  outputs: GenerateOutput[]
  included: boolean
}

export interface LinkedGroup {
  groupKey: string
  enabled: boolean
  // Every rule listed in the group, switched on or not.
  ruleCount: number
  // The rules of the linking framework that connect the group's rules to the anchors.
  linkingControlIds: string[]
}

export interface CannotGenerateRule {
  ruleId: string
  reason: string
}

export interface ScopeCounts {
  primary: number
  linked: number
  // Included rules reached through a related hop; they are also in primary or linked.
  related: number
  manual: number
  total: number
}

export interface ScopeResult {
  primary: ScopedRule[]
  linked: ScopedRule[]
  linkedGroups: LinkedGroup[]
  manualAnchorIds: string[]
  cannotGenerate: CannotGenerateRule[]
  counts: ScopeCounts
}

interface Placement {
  placement: ScopedRule['placement']
  groupKey: string
  viaRelated: boolean
  // 0 for a seed, else the number of hops to the anchor.
  pathLength: number
}

function joinedAsList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}

function cannotGenerateReason(outputs: readonly GenerateOutput[], platform: GeneratePlatform): string {
  const outputLabels = outputs.map((output) => GENERATE_OUTPUT_LABELS[output])
  return `No generator for ${joinedAsList(outputLabels)} on ${platform.label} yet`
}

// Framework controls (ISM, Essential Eight, NIST) have no target; a manual rule written for another
// operating system cannot be met by this platform's checks.
function isAnchorOnPlatform(row: RuleRow, platform: GeneratePlatform): boolean {
  return row.targetKeys.every((targetKey) => targetKey === NO_TARGET_KEY) || isRowOnPlatform(row, platform)
}

function seedRows(input: ScopeInput): RuleRow[] {
  if (input.mode === 'selected') {
    return [...input.selectedRuleIds].flatMap((ruleId) => {
      const row = input.rowsById.get(ruleId)
      return row === undefined ? [] : [row]
    })
  }
  return [...input.rowsById.values()].filter((row) => row.benchmarks.some((benchmark) => input.benchmarks.includes(benchmark)))
}

function seedGroupKey(row: RuleRow, input: ScopeInput): string {
  if (input.mode === 'selected') return SELECTED_RULES_GROUP
  return input.benchmarks.find((benchmark) => row.benchmarks.includes(benchmark)) ?? SELECTED_RULES_GROUP
}

function groupKeyRank(groupKey: string, benchmarks: readonly string[]): number {
  const benchmarkIndex = benchmarks.indexOf(groupKey)
  return benchmarkIndex === -1 ? benchmarks.length : benchmarkIndex
}

function compareGroupKeys(left: string, right: string, benchmarks: readonly string[]): number {
  return groupKeyRank(left, benchmarks) - groupKeyRank(right, benchmarks) || compareText(left, right)
}

// Negative when left is the stronger placement: primary over linked, supports over related, shorter path, group key order.
function comparePlacements(left: Placement, right: Placement, benchmarks: readonly string[]): number {
  const placementRank = (placement: Placement) => (placement.placement === 'primary' ? 0 : 1)
  const relatedRank = (placement: Placement) => (placement.viaRelated ? 1 : 0)
  return (
    placementRank(left) - placementRank(right) ||
    relatedRank(left) - relatedRank(right) ||
    left.pathLength - right.pathLength ||
    compareGroupKeys(left.groupKey, right.groupKey, benchmarks)
  )
}

function isIncludedByDefault(placement: Pick<Placement, 'placement' | 'groupKey'>, disabledLinkedGroups: readonly string[]): boolean {
  return !(placement.placement === 'linked' && disabledLinkedGroups.includes(placement.groupKey))
}

function isIncluded(ruleId: string, placement: Placement, input: ScopeInput): boolean {
  const override = input.ruleOverrides[ruleId]
  if (override !== undefined) return override === 'include'
  return isIncludedByDefault(placement, input.disabledLinkedGroups)
}

// The override that makes a rule included or not; null when its framework switch already does,
// so the stored overrides only ever hold the user's exceptions.
export function overrideForInclusion(scopedRule: ScopedRule, included: boolean, disabledLinkedGroups: readonly string[]): RuleOverride | null {
  if (included === isIncludedByDefault(scopedRule, disabledLinkedGroups)) return null
  return included ? 'include' : 'exclude'
}

// How a rule came into the run, e.g. "supports ism-0421" or "linked via ac-11, which supports ism-0421";
// null for a rule that carries a chosen framework or was selected itself.
export function scopedRuleRelation(scopedRule: ScopedRule): string | null {
  const [shortestPath] = [...scopedRule.supports].sort((left, right) => left.path.length - right.path.length)
  if (shortestPath === undefined) return null
  const [firstHop, ...laterHops] = shortestPath.path
  if (laterHops.length === 0) {
    const anchorLabels = scopedRule.supports.map((support) => upstreamRuleId(support.controlId))
    return `${hopVerb(firstHop)} ${anchorLabels.join(', ')}`
  }
  const via = [upstreamRuleId(firstHop.toRuleId), ...laterHops.map((hop) => `which ${hopVerb(hop)} ${upstreamRuleId(hop.toRuleId)}`)].join(', ')
  return scopedRule.placement === 'linked' ? `linked via ${via}` : `via ${via}`
}

function linkedGroupsOf(linked: readonly ScopedRule[], input: ScopeInput): LinkedGroup[] {
  const rulesByGroup = new Map<string, ScopedRule[]>()
  for (const scopedRule of linked) {
    let groupRules = rulesByGroup.get(scopedRule.groupKey)
    if (groupRules === undefined) {
      groupRules = []
      rulesByGroup.set(scopedRule.groupKey, groupRules)
    }
    groupRules.push(scopedRule)
  }
  return [...rulesByGroup]
    .sort(([leftKey], [rightKey]) => compareText(leftKey, rightKey))
    .map(([groupKey, rules]): LinkedGroup => {
      const linkingControlIds = new Set<string>()
      for (const scopedRule of rules) {
        for (const { path } of scopedRule.supports) {
          if (path.length < 2) continue
          const ruleNextToAnchor = path[path.length - 1].fromRuleId
          if (input.rowsById.get(ruleNextToAnchor)?.sourceName === groupKey) linkingControlIds.add(ruleNextToAnchor)
        }
      }
      return {
        groupKey,
        enabled: !input.disabledLinkedGroups.includes(groupKey),
        ruleCount: rules.length,
        linkingControlIds: [...linkingControlIds].sort(compareText),
      }
    })
}

export function resolveScope(input: ScopeInput): ScopeResult {
  const platform = platformById(input.platform)
  const generatableOutputs = (row: RuleRow): GenerateOutput[] =>
    input.outputs.filter((output) => generatorFor(output, platform.id)?.canGenerateRow(row) ?? false)
  const isGeneratableSupporter = (row: RuleRow): boolean =>
    isRowOnPlatform(row, platform) && row.assessment.status === 'automated' && generatableOutputs(row).length > 0

  const bestPlacementByRule = new Map<string, { row: RuleRow; placement: Placement }>()
  const offerPlacement = (row: RuleRow, placement: Placement) => {
    const current = bestPlacementByRule.get(row.ref.id)
    if (current === undefined || comparePlacements(placement, current.placement, input.benchmarks) < 0) {
      bestPlacementByRule.set(row.ref.id, { row, placement })
    }
  }

  const anchors: { ruleId: string; groupKey: string }[] = []
  const cannotGenerate: CannotGenerateRule[] = []
  for (const row of seedRows(input)) {
    const ruleId = row.ref.id
    const groupKey = seedGroupKey(row, input)
    if (row.assessment.status === 'manual') {
      if (isAnchorOnPlatform(row, platform)) anchors.push({ ruleId, groupKey })
      continue
    }
    if (!isRowOnPlatform(row, platform)) continue
    if (generatableOutputs(row).length === 0) {
      cannotGenerate.push({ ruleId, reason: cannotGenerateReason(input.outputs, platform) })
      continue
    }
    offerPlacement(row, { placement: 'primary', groupKey, viaRelated: false, pathLength: 0 })
  }

  const supportsByRule = new Map<string, SupportedControlPath[]>()
  for (const anchor of anchors) {
    for (const supporter of cachedSupporterPaths(anchor.ruleId, input.byRule, input.followRelated)) {
      const supporterRow = input.rowsById.get(supporter.ruleId)
      if (supporterRow === undefined || !isGeneratableSupporter(supporterRow)) continue
      const isDirect = supporter.path.length === 1
      const linkingRow = input.rowsById.get(supporter.path[0].toRuleId)
      if (linkingRow === undefined) continue
      let supportedControls = supportsByRule.get(supporter.ruleId)
      if (supportedControls === undefined) {
        supportedControls = []
        supportsByRule.set(supporter.ruleId, supportedControls)
      }
      supportedControls.push({ controlId: anchor.ruleId, path: reversedSupportPath(supporter.path) })
      offerPlacement(supporterRow, {
        placement: isDirect ? 'primary' : 'linked',
        groupKey: isDirect ? anchor.groupKey : linkingRow.sourceName,
        viaRelated: supporter.viaRelated,
        pathLength: supporter.path.length,
      })
    }
  }

  const scopedRules = [...bestPlacementByRule].map(([ruleId, { row, placement }]): ScopedRule => {
    const supports = [...(supportsByRule.get(ruleId) ?? [])].sort((left, right) => compareText(left.controlId, right.controlId))
    return {
      ruleId,
      placement: placement.placement,
      groupKey: placement.groupKey,
      viaRelated: placement.viaRelated,
      isSeed: placement.pathLength === 0,
      supports,
      outputs: generatableOutputs(row),
      included: isIncluded(ruleId, placement, input),
    }
  })
  const compareScopedRules = (left: ScopedRule, right: ScopedRule) =>
    compareGroupKeys(left.groupKey, right.groupKey, input.benchmarks) || compareText(left.ruleId, right.ruleId)
  const primary = scopedRules.filter((scopedRule) => scopedRule.placement === 'primary').sort(compareScopedRules)
  const linked = scopedRules.filter((scopedRule) => scopedRule.placement === 'linked').sort(compareScopedRules)

  const includedRules = scopedRules.filter((scopedRule) => scopedRule.included)
  const includedPrimaryCount = includedRules.filter((scopedRule) => scopedRule.placement === 'primary').length
  const includedLinkedCount = includedRules.length - includedPrimaryCount
  return {
    primary,
    linked,
    linkedGroups: linkedGroupsOf(linked, input),
    manualAnchorIds: anchors.map((anchor) => anchor.ruleId).sort(compareText),
    cannotGenerate: cannotGenerate.sort((left, right) => compareText(left.ruleId, right.ruleId)),
    counts: {
      primary: includedPrimaryCount,
      linked: includedLinkedCount,
      related: includedRules.filter((scopedRule) => scopedRule.viaRelated).length,
      manual: anchors.length,
      total: includedPrimaryCount + includedLinkedCount,
    },
  }
}

export function frameworkRuleCount(input: Omit<ScopeInput, 'benchmarks' | 'mode'>, benchmark: string): number {
  return resolveScope({ ...input, mode: 'frameworks', benchmarks: [benchmark] }).counts.total
}
