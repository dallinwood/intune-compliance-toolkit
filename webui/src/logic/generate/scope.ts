// Turns the Generate wizard's choices into the rules it shows and generates.
// Design: docs/superpowers/specs/2026-12-08-generate-wizard-design.md, "Rule resolution (pure logic)",
// and docs/superpowers/specs/2026-12-09-generate-wizard-round-2-design.md, goals 3 to 5.

import type { RuleRow } from '../../types/rule-row'
import { NO_TARGET_KEY } from '../applicability'
import { compareText } from '../catalogIndex'
import { cachedSupporterPaths } from '../indirectMappings'
import type { MappedRule } from '../mappingIndex'
import { upstreamRuleId } from '../ruleDisplay'
import { hopVerb, reversedSupportPath, type SupportedControlPath } from '../supportingChecks'
import { chosenGroupsOfRow, platformGroupById, rulePlatformKey, type PlatformGroup } from '../platformGroups'
import { GENERATE_OUTPUT_LABELS, type GenerateOutput, type GeneratePlatformId } from './platforms'
import { generatorFor } from './registry'

export const SELECTED_RULES_GROUP = 'selected-rules'

export type RuleOverride = 'include' | 'exclude'

export interface ScopeInput {
  outputs: readonly GenerateOutput[]
  // Never empty; a rule is in the run when it is on any of them.
  platforms: readonly GeneratePlatformId[]
  mode: 'frameworks' | 'selected'
  // Source names. A chosen framework with no chosen benchmark of its own is covered whole.
  frameworks: readonly string[]
  benchmarks: readonly string[]
  selectedRuleIds: ReadonlySet<string>
  followRelated: boolean
  disabledLinkedGroups: readonly string[]
  // Keyed by rulePlatformKey.
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  rowsById: ReadonlyMap<string, RuleRow>
  byRule: ReadonlyMap<string, MappedRule[]>
}

export interface ScopedRulePlatform {
  platformId: string
  outputs: GenerateOutput[]
  included: boolean
}

export interface ScopedRule {
  ruleId: string
  placement: 'primary' | 'linked'
  // For primary rules "<sourceName>" (a whole framework), "<sourceName>|<benchmark>" (a narrowed one) or
  // SELECTED_RULES_GROUP; the linking framework's source name for linked rules.
  groupKey: string
  // Every primary group the rule qualifies for, strongest first; empty for linked rules.
  groupKeys: string[]
  viaRelated: boolean
  // Hand-picked, or a chosen framework's own rule: in the run for its own sake, so never a supporting check,
  // even when it also supports a manual anchor.
  isSeed: boolean
  // Every manual anchor the rule supports, each by its shortest path (supporter -> anchor).
  supports: SupportedControlPath[]
  // Every chosen platform with an output that can build the rule, in platform order.
  platforms: ScopedRulePlatform[]
  // Every output any of its platforms builds.
  outputs: GenerateOutput[]
  // Included on at least one platform.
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
  // The panel the review lists it in: the first chosen group that seeds it.
  groupKey: string
  // The chosen platforms the rule is on.
  platformIds: string[]
}

export interface ScopeCounts {
  primary: number
  linked: number
  // Included rules reached through a related hop; they are also in primary or linked.
  related: number
  // Manual controls covered by at least one included rule.
  automatableControls: number
  total: number
}

export interface ScopeResult {
  primary: ScopedRule[]
  linked: ScopedRule[]
  linkedGroups: LinkedGroup[]
  // Every manual control in scope that mappings start from, covered or not.
  anchorIds: string[]
  automatableControlIds: string[]
  cannotGenerate: CannotGenerateRule[]
  counts: ScopeCounts
}

interface BuildablePlatform {
  platform: PlatformGroup
  outputs: GenerateOutput[]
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

function cannotGenerateReason(outputs: readonly GenerateOutput[], platforms: readonly PlatformGroup[]): string {
  const outputLabels = outputs.map((output) => GENERATE_OUTPUT_LABELS[output])
  return `No generator for ${joinedAsList(outputLabels)} on ${joinedAsList(platforms.map((platform) => platform.label))} yet`
}

// The chosen platforms whose checks can meet a manual rule. Framework controls (ISM, Essential Eight, NIST)
// have no target, so every chosen platform; a manual rule written for an operating system only that one.
function anchorPlatforms(row: RuleRow, chosenPlatforms: readonly PlatformGroup[]): PlatformGroup[] {
  if (row.targetKeys.every((targetKey) => targetKey === NO_TARGET_KEY)) return [...chosenPlatforms]
  return chosenGroupsOfRow(row, chosenPlatforms)
}

const GROUP_KEY_SEPARATOR = '|'

export function groupKeyParts(groupKey: string): { framework: string; benchmark: string | null } {
  const separatorPosition = groupKey.indexOf(GROUP_KEY_SEPARATOR)
  if (separatorPosition === -1) return { framework: groupKey, benchmark: null }
  return { framework: groupKey.slice(0, separatorPosition), benchmark: groupKey.slice(separatorPosition + GROUP_KEY_SEPARATOR.length) }
}

function narrowedGroupKey(framework: string, benchmark: string): string {
  return `${framework}${GROUP_KEY_SEPARATOR}${benchmark}`
}

// The chosen benchmarks each chosen framework carries, in the order they were chosen; a framework
// with none is covered whole.
function chosenBenchmarksByFramework(input: ScopeInput): Map<string, string[]> {
  const carriedByFramework = new Map<string, Set<string>>(input.frameworks.map((framework) => [framework, new Set<string>()]))
  for (const row of input.rowsById.values()) {
    const carried = carriedByFramework.get(row.sourceName)
    if (carried === undefined) continue
    for (const benchmark of row.benchmarks) {
      if (input.benchmarks.includes(benchmark)) carried.add(benchmark)
    }
  }
  return new Map(
    [...carriedByFramework].map(([framework, carried]) => [framework, input.benchmarks.filter((benchmark) => carried.has(benchmark))]),
  )
}

interface Seed {
  row: RuleRow
  // Strongest first.
  groupKeys: string[]
}

function seeds(input: ScopeInput): Seed[] {
  if (input.mode === 'selected') {
    return [...input.selectedRuleIds].flatMap((ruleId) => {
      const row = input.rowsById.get(ruleId)
      return row === undefined ? [] : [{ row, groupKeys: [SELECTED_RULES_GROUP] }]
    })
  }
  const narrowingByFramework = chosenBenchmarksByFramework(input)
  return [...input.rowsById.values()].flatMap((row): Seed[] => {
    const narrowingBenchmarks = narrowingByFramework.get(row.sourceName)
    if (narrowingBenchmarks === undefined) return []
    if (narrowingBenchmarks.length === 0) return [{ row, groupKeys: [row.sourceName] }]
    const carriedBenchmarks = narrowingBenchmarks.filter((benchmark) => row.benchmarks.includes(benchmark))
    if (carriedBenchmarks.length === 0) return []
    return [{ row, groupKeys: carriedBenchmarks.map((benchmark) => narrowedGroupKey(row.sourceName, benchmark)) }]
  })
}

// Chosen frameworks in their chosen order, a narrowed one's groups in its benchmarks' order; anything else after them.
function compareGroupKeys(left: string, right: string, input: ScopeInput): number {
  const rank = (groupKey: string): [number, number] => {
    const { framework, benchmark } = groupKeyParts(groupKey)
    const frameworkIndex = input.frameworks.indexOf(framework)
    if (frameworkIndex === -1) return [input.frameworks.length, 0]
    return [frameworkIndex, benchmark === null ? -1 : input.benchmarks.indexOf(benchmark)]
  }
  const [leftFrameworkRank, leftBenchmarkRank] = rank(left)
  const [rightFrameworkRank, rightBenchmarkRank] = rank(right)
  return leftFrameworkRank - rightFrameworkRank || leftBenchmarkRank - rightBenchmarkRank || compareText(left, right)
}

// Negative when left is the stronger placement: primary over linked, supports over related, shorter path, group key order.
function comparePlacements(left: Placement, right: Placement, input: ScopeInput): number {
  const placementRank = (placement: Placement) => (placement.placement === 'primary' ? 0 : 1)
  const relatedRank = (placement: Placement) => (placement.viaRelated ? 1 : 0)
  return (
    placementRank(left) - placementRank(right) ||
    relatedRank(left) - relatedRank(right) ||
    left.pathLength - right.pathLength ||
    compareGroupKeys(left.groupKey, right.groupKey, input)
  )
}

function isIncludedByDefault(placement: Pick<Placement, 'placement' | 'groupKey'>, disabledLinkedGroups: readonly string[]): boolean {
  return !(placement.placement === 'linked' && disabledLinkedGroups.includes(placement.groupKey))
}

function isIncludedOn(ruleId: string, platformId: string, placement: Placement, input: ScopeInput): boolean {
  const override = input.ruleOverrides[rulePlatformKey(ruleId, platformId)]
  if (override !== undefined) return override === 'include'
  return isIncludedByDefault(placement, input.disabledLinkedGroups)
}

// The override that makes a rule included or not on one platform; null when its framework switch already does,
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
  const chosenPlatforms = input.platforms.map(platformGroupById)
  const buildablePlatformsByRule = new Map<string, BuildablePlatform[]>()
  // The chosen platforms the row is on that can build it, each with the outputs that can.
  const buildablePlatforms = (row: RuleRow): BuildablePlatform[] => {
    const cached = buildablePlatformsByRule.get(row.ref.id)
    if (cached !== undefined) return cached
    const buildable = chosenGroupsOfRow(row, chosenPlatforms)
      .map((platform) => ({
        platform,
        outputs: input.outputs.filter((output) => generatorFor(output, platform.id)?.canGenerateRow(row, platform) ?? false),
      }))
      .filter((candidate) => candidate.outputs.length > 0)
    buildablePlatformsByRule.set(row.ref.id, buildable)
    return buildable
  }
  const isGeneratableSupporterOn = (row: RuleRow, anchorPlatformIds: ReadonlySet<string>): boolean =>
    row.assessment.status === 'automated' && buildablePlatforms(row).some((candidate) => anchorPlatformIds.has(candidate.platform.id))

  const placementsByRule = new Map<string, { row: RuleRow; placements: Placement[] }>()
  const offerPlacement = (row: RuleRow, placement: Placement) => {
    const offered = placementsByRule.get(row.ref.id)
    if (offered === undefined) placementsByRule.set(row.ref.id, { row, placements: [placement] })
    else offered.placements.push(placement)
  }

  const anchors: { ruleId: string; groupKeys: string[]; platformIds: ReadonlySet<string> }[] = []
  const cannotGenerate: CannotGenerateRule[] = []
  for (const { row, groupKeys } of seeds(input)) {
    const ruleId = row.ref.id
    if (row.assessment.status === 'manual') {
      const platformsOfAnchor = anchorPlatforms(row, chosenPlatforms)
      if (platformsOfAnchor.length > 0) anchors.push({ ruleId, groupKeys, platformIds: new Set(platformsOfAnchor.map((platform) => platform.id)) })
      continue
    }
    const platformsOfRow = chosenGroupsOfRow(row, chosenPlatforms)
    if (platformsOfRow.length === 0) continue
    if (buildablePlatforms(row).length === 0) {
      const groupKey = [...groupKeys].sort((left, right) => compareGroupKeys(left, right, input))[0]
      cannotGenerate.push({
        ruleId,
        reason: cannotGenerateReason(input.outputs, platformsOfRow),
        groupKey,
        platformIds: platformsOfRow.map((platform) => platform.id),
      })
      continue
    }
    for (const groupKey of groupKeys) offerPlacement(row, { placement: 'primary', groupKey, viaRelated: false, pathLength: 0 })
  }

  const supportsByRule = new Map<string, SupportedControlPath[]>()
  for (const anchor of anchors) {
    for (const supporter of cachedSupporterPaths(anchor.ruleId, input.byRule, input.followRelated)) {
      const supporterRow = input.rowsById.get(supporter.ruleId)
      if (supporterRow === undefined || !isGeneratableSupporterOn(supporterRow, anchor.platformIds)) continue
      const isDirect = supporter.path.length === 1
      const linkingRow = input.rowsById.get(supporter.path[0].toRuleId)
      if (linkingRow === undefined) continue
      let supportedControls = supportsByRule.get(supporter.ruleId)
      if (supportedControls === undefined) {
        supportedControls = []
        supportsByRule.set(supporter.ruleId, supportedControls)
      }
      supportedControls.push({ controlId: anchor.ruleId, path: reversedSupportPath(supporter.path) })
      const placementGroupKeys = isDirect ? anchor.groupKeys : [linkingRow.sourceName]
      for (const groupKey of placementGroupKeys) {
        offerPlacement(supporterRow, {
          placement: isDirect ? 'primary' : 'linked',
          groupKey,
          viaRelated: supporter.viaRelated,
          pathLength: supporter.path.length,
        })
      }
    }
  }

  const scopedRules = [...placementsByRule].map(([ruleId, { row, placements }]): ScopedRule => {
    const strongestFirst = [...placements].sort((left, right) => comparePlacements(left, right, input))
    const placement = strongestFirst[0]
    const primaryGroupKeys = strongestFirst.filter((candidate) => candidate.placement === 'primary').map((candidate) => candidate.groupKey)
    const supports = [...(supportsByRule.get(ruleId) ?? [])].sort((left, right) => compareText(left.controlId, right.controlId))
    const platforms = buildablePlatforms(row).map(
      ({ platform, outputs }): ScopedRulePlatform => ({ platformId: platform.id, outputs, included: isIncludedOn(ruleId, platform.id, placement, input) }),
    )
    return {
      ruleId,
      placement: placement.placement,
      groupKey: placement.groupKey,
      groupKeys: [...new Set(primaryGroupKeys)],
      viaRelated: placement.viaRelated,
      isSeed: placement.pathLength === 0,
      supports,
      platforms,
      outputs: input.outputs.filter((output) => platforms.some((entry) => entry.outputs.includes(output))),
      included: platforms.some((entry) => entry.included),
    }
  })
  const compareScopedRules = (left: ScopedRule, right: ScopedRule) =>
    compareGroupKeys(left.groupKey, right.groupKey, input) || compareText(left.ruleId, right.ruleId)
  const primary = scopedRules.filter((scopedRule) => scopedRule.placement === 'primary').sort(compareScopedRules)
  const linked = scopedRules.filter((scopedRule) => scopedRule.placement === 'linked').sort(compareScopedRules)

  const includedRules = scopedRules.filter((scopedRule) => scopedRule.included)
  const includedPrimaryCount = includedRules.filter((scopedRule) => scopedRule.placement === 'primary').length
  const includedLinkedCount = includedRules.length - includedPrimaryCount
  const coveredControlIds = new Set(
    includedRules
      .filter((scopedRule) => scopedRule.outputs.length > 0)
      .flatMap((scopedRule) => scopedRule.supports.map((supportedControl) => supportedControl.controlId)),
  )
  const anchorIds = anchors.map((anchor) => anchor.ruleId).sort(compareText)
  const automatableControlIds = anchorIds.filter((anchorId) => coveredControlIds.has(anchorId))
  return {
    primary,
    linked,
    linkedGroups: linkedGroupsOf(linked, input),
    anchorIds,
    automatableControlIds,
    cannotGenerate: cannotGenerate.sort((left, right) => compareText(left.ruleId, right.ruleId)),
    counts: {
      primary: includedPrimaryCount,
      linked: includedLinkedCount,
      related: includedRules.filter((scopedRule) => scopedRule.viaRelated).length,
      automatableControls: automatableControlIds.length,
      total: includedPrimaryCount + includedLinkedCount,
    },
  }
}

type SingleChoiceInput = Omit<ScopeInput, 'frameworks' | 'benchmarks' | 'mode'>

export function frameworkRuleCount(input: SingleChoiceInput, framework: string): number {
  return resolveScope({ ...input, mode: 'frameworks', frameworks: [framework], benchmarks: [] }).counts.total
}

export function benchmarkRuleCount(input: SingleChoiceInput, framework: string, benchmark: string): number {
  // Without this check a benchmark the framework does not carry would narrow nothing and count the whole framework.
  const frameworkCarriesBenchmark = [...input.rowsById.values()].some((row) => row.sourceName === framework && row.benchmarks.includes(benchmark))
  if (!frameworkCarriesBenchmark) return 0
  return resolveScope({ ...input, mode: 'frameworks', frameworks: [framework], benchmarks: [benchmark] }).counts.total
}

export interface CoverageBreakdown {
  // Included primary rules per group; a rule in several groups counts in each.
  byGroup: { groupKey: string; count: number }[]
  // Included linked rules per linking framework (source name), 0 omitted; shown after the primary rows.
  linkedByGroup: { groupKey: string; count: number }[]
  // How much more the group rows add up to than the primary rules; shown as a negative row.
  overlap: number
  direct: number
  linked: number
  related: number
  automatableControls: number
}

export function coverageBreakdown(scope: ScopeResult): CoverageBreakdown {
  // Groups in listing order: those rules are listed under first, then any a rule only also qualifies for.
  const countByGroup = new Map<string, number>(scope.primary.map((scopedRule) => [scopedRule.groupKey, 0]))
  for (const scopedRule of scope.primary) {
    for (const groupKey of scopedRule.groupKeys) {
      const count = countByGroup.get(groupKey) ?? 0
      countByGroup.set(groupKey, scopedRule.included ? count + 1 : count)
    }
  }
  const byGroup = [...countByGroup].map(([groupKey, count]) => ({ groupKey, count }))
  const groupRowSum = byGroup.reduce((sum, group) => sum + group.count, 0)
  const linkedCountByGroup = new Map<string, number>()
  for (const scopedRule of scope.linked) {
    if (scopedRule.included) linkedCountByGroup.set(scopedRule.groupKey, (linkedCountByGroup.get(scopedRule.groupKey) ?? 0) + 1)
  }
  const linkedByGroup = [...linkedCountByGroup].map(([groupKey, count]) => ({ groupKey, count }))
  return {
    byGroup,
    linkedByGroup,
    overlap: groupRowSum - scope.counts.primary,
    direct: scope.counts.primary,
    linked: scope.counts.linked,
    related: scope.counts.related,
    automatableControls: scope.counts.automatableControls,
  }
}

// Every rule-platform key the scope offers a choice for, including rules no chosen platform can build.
export function scopeRuleKeysOf(scope: ScopeResult | null): Set<string> {
  if (scope === null) return new Set()
  const builtKeys = [...scope.primary, ...scope.linked].flatMap((scopedRule) =>
    scopedRule.platforms.map((platformEntry) => rulePlatformKey(scopedRule.ruleId, platformEntry.platformId)),
  )
  const unbuildableKeys = scope.cannotGenerate.flatMap((unsupported) =>
    unsupported.platformIds.map((platformId) => rulePlatformKey(unsupported.ruleId, platformId)),
  )
  return new Set([...builtKeys, ...unbuildableKeys])
}
