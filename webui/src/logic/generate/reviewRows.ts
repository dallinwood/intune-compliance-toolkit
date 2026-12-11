// Merges what each chosen platform's download plan says about a rule into the one review row the rule gets.
// Design: docs/superpowers/specs/2026-12-11-multi-platform-generate-design.md, goal 4.

import { GENERATE_CHECK_IDS, buildGenerateChecks, type GenerateCheck } from '../generateChecks'
import type { VocabularyIndex } from '../vocabulary'
import type { CannotGenerateNote, DownloadPlan, DownloadPlanRuleNote, IncludeChoice, PlatformRun } from './downloadPlan'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import type { GeneratorContext } from './registry'
import { countRemediationPackages, type RemediationPackaging } from './remediationPackages'
import { matchesRuleFilter, ruleNotes, type NotInDownloadCounts, type NotesFilter, type RuleNote, type RuleNotes } from './ruleNotes'
import { rulePlatformKey, type PlatformGroup } from '../platformGroups'
import type { RuleOverride, ScopedRule, ScopeResult } from './scope'
import { ruleIdsOnPlatform } from './wizardState'

export interface RuleTitle {
  id: string
  title: string
}

// What one platform's download plan does with the rules included on that platform.
export interface PlatformOutcome {
  platformId: string
  label: string
  generatedRuleIds: ReadonlySet<string>
  // Rules included on this platform that no output generates there, with why.
  rejectedById: ReadonlyMap<string, CannotGenerateNote>
  needsValue: readonly DownloadPlanRuleNote[]
  includedForAllVersions: readonly RuleTitle[]
  includedAsSystem: readonly RuleTitle[]
}

export function platformOutcomeOf(platform: { id: string; label: string }, plan: DownloadPlan): PlatformOutcome {
  const generatedRuleIds = new Set(plan.byOutput.flatMap((outputPlan) => outputPlan.generatable.map((rule) => rule.id)))
  const rejectedById = new Map<string, CannotGenerateNote>()
  for (const note of plan.byOutput.flatMap((outputPlan) => outputPlan.cannotGenerate)) {
    if (!generatedRuleIds.has(note.id)) rejectedById.set(note.id, note)
  }
  return {
    platformId: platform.id,
    label: platform.label,
    generatedRuleIds,
    rejectedById,
    needsValue: plan.needsValue,
    includedForAllVersions: plan.includedForAllVersions,
    includedAsSystem: plan.includedAsSystem,
  }
}

// The checks that are about a rule on this one platform; checks about the rule itself are built once, for every platform.
function platformChecksOf(outcome: PlatformOutcome): GenerateCheck[] {
  const rejected = [...outcome.rejectedById.values()]
  return buildGenerateChecks({
    needsValue: [],
    cannotGenerate: rejected.filter((note) => note.includeChoice === null),
    noMacosVersion: rejected.filter((note) => note.includeChoice === 'all-versions'),
    includedForAllVersions: outcome.includedForAllVersions,
    leftOutAsSystem: rejected.filter((note) => note.includeChoice === 'user-settings'),
    includedAsSystem: outcome.includedAsSystem,
    skippedCustomChanges: [],
    customChanges: [],
    newestReleaseChanges: [],
    historyUnavailableSourceLabels: [],
  })
}

// Organisation values belong to the rule, not a platform, so a rule needing one is listed once.
export function neededValuesOf(outcomes: readonly PlatformOutcome[]): DownloadPlanRuleNote[] {
  return [...new Map(outcomes.flatMap((outcome) => outcome.needsValue).map((note) => [note.id, note] as const).reverse()).values()].reverse()
}

const SEVERITY_RANK: Record<RuleNote['severity'], number> = { warning: 0, info: 1 }

// The order one combined check list would give: warnings first, then catalogue order.
function compareNotes(left: RuleNote, right: RuleNote): number {
  return SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || GENERATE_CHECK_IDS.indexOf(left.checkId) - GENERATE_CHECK_IDS.indexOf(right.checkId)
}

export interface MergedRuleNotesInput {
  outcomes: readonly PlatformOutcome[]
  // Checks about rules themselves, whatever the platform: values, custom changes, release changes, unbuildable seeds.
  neutralChecks: readonly GenerateCheck[]
  // Rows on more than one chosen platform, whose platform notes say which platform they are about.
  severalPlatformRuleIds: ReadonlySet<string>
}

export function mergedRuleNotes({ outcomes, neutralChecks, severalPlatformRuleIds }: MergedRuleNotesInput): RuleNotes {
  const neutral = ruleNotes(neutralChecks)
  const labelByPlatform = new Map(outcomes.map((outcome) => [outcome.platformId, outcome.label]))
  const noteLists = [neutral.byRule, ...outcomes.map((outcome) => ruleNotes(platformChecksOf(outcome), outcome.platformId).byRule)]
  const byRule = new Map<string, RuleNote[]>()
  for (const notesByRule of noteLists) {
    for (const [ruleId, notes] of notesByRule) byRule.set(ruleId, [...(byRule.get(ruleId) ?? []), ...notes])
  }
  for (const [ruleId, notes] of byRule) {
    const prefixed = notes.map((note) =>
      note.platformId !== null && severalPlatformRuleIds.has(ruleId)
        ? { ...note, message: `${labelByPlatform.get(note.platformId) ?? note.platformId}: ${note.message}` }
        : note,
    )
    byRule.set(ruleId, prefixed.sort(compareNotes))
  }
  return { byRule, general: neutral.general }
}

export interface ReviewRowPlatform {
  platformId: string
  label: string
  // The scope's choice on this platform, before the generator has its say.
  included: boolean
  outputs: GenerateOutput[]
  removedByYou: boolean
  // Why the generator leaves the rule out on this platform; null while loading or when it is built there.
  leftOutReason: string | null
  // Set when the user may include the rule on this platform although it is left out by default, whether or not they did.
  includeChoice: IncludeChoice | null
  // Rejected on this platform with nothing the user can do about it.
  cannotGenerate: boolean
  inDownload: boolean
}

export interface ReviewRow {
  ruleId: string
  // The chosen platforms the rule is on, for the Platform filter.
  platformIds: string[]
  platforms: ReviewRowPlatform[]
  // Each prefixed with its platform when the row is on several.
  leftOutReasons: string[]
  // Listed, but the download will not contain it on any platform, apart from the user unticking it everywhere.
  notInDownload: boolean
}

export interface ReviewRowInput {
  scopedRule: ScopedRule
  // Null while the rules are still loading.
  outcomes: readonly PlatformOutcome[] | null
  labelOf: (platformId: string) => string
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  // Set for a seed that no chosen output can build on any of its platforms.
  unsupported?: { reason: string; platformIds: readonly string[] }
}

function leftOutReasonOf(rejected: CannotGenerateNote | undefined): string | null {
  if (rejected === undefined) return null
  if (rejected.includeChoice === 'all-versions') return "Left out: mSCP doesn't list which macOS versions this rule applies to."
  if (rejected.includeChoice === 'user-settings') return `Left out: ${rejected.reason}`
  return `Can't be generated: ${rejected.reason}`
}

function includeChoiceOf(outcome: PlatformOutcome | undefined, ruleId: string): IncludeChoice | null {
  if (outcome === undefined) return null
  const rejectedChoice = outcome.rejectedById.get(ruleId)?.includeChoice ?? null
  if (outcome.includedForAllVersions.some((rule) => rule.id === ruleId) || rejectedChoice === 'all-versions') return 'all-versions'
  if (outcome.includedAsSystem.some((rule) => rule.id === ruleId) || rejectedChoice === 'user-settings') return 'user-settings'
  return null
}

export function reviewRowOf({ scopedRule, outcomes, labelOf, ruleOverrides, unsupported }: ReviewRowInput): ReviewRow {
  const { ruleId } = scopedRule
  const platforms = scopedRule.platforms.map((platformEntry): ReviewRowPlatform => {
    const outcome = outcomes?.find((candidate) => candidate.platformId === platformEntry.platformId)
    const rejected = outcome?.rejectedById.get(ruleId)
    const leftOutReason = leftOutReasonOf(rejected)
    return {
      platformId: platformEntry.platformId,
      label: labelOf(platformEntry.platformId),
      included: platformEntry.included,
      outputs: platformEntry.outputs,
      removedByYou: ruleOverrides[rulePlatformKey(ruleId, platformEntry.platformId)] === 'exclude',
      leftOutReason,
      includeChoice: includeChoiceOf(outcome, ruleId),
      cannotGenerate: rejected !== undefined && rejected.includeChoice === null,
      inDownload: platformEntry.included && leftOutReason === null,
    }
  })
  const isOnSeveralPlatforms = platforms.length > 1
  const leftOutReasons =
    unsupported !== undefined
      ? [`Can't be generated: ${unsupported.reason}`]
      : platforms.flatMap((platformEntry) =>
          platformEntry.leftOutReason === null ? [] : [isOnSeveralPlatforms ? `${platformEntry.label}: ${platformEntry.leftOutReason}` : platformEntry.leftOutReason],
        )
  const isGeneratedSomewhere = (outcomes ?? []).some((outcome) => outcome.generatedRuleIds.has(ruleId))
  return {
    ruleId,
    platformIds: unsupported !== undefined ? [...unsupported.platformIds] : platforms.map((platformEntry) => platformEntry.platformId),
    platforms,
    leftOutReasons,
    notInDownload: unsupported !== undefined || (outcomes !== null && scopedRule.included && !isGeneratedSomewhere),
  }
}

// Rows nothing the user can do brings into the download: unbuildable seeds, and rules rejected everywhere they are built.
export function cannotGenerateRuleIds(rows: readonly ReviewRow[]): Set<string> {
  return new Set(
    rows
      .filter((row) => row.notInDownload && (row.platforms.length === 0 || row.platforms.some((platformEntry) => platformEntry.cannotGenerate)))
      .map((row) => row.ruleId),
  )
}

// Each row the download lacks is counted once, by the first reason that applies on any of its platforms.
export function notInDownloadCounts(rows: readonly ReviewRow[], needsValueRuleIds: ReadonlySet<string>): NotInDownloadCounts {
  const counts: NotInDownloadCounts = { needsValue: 0, noMacosVersion: 0, runAsSystem: 0, cannotGenerate: 0, couldNotLoad: 0 }
  const cannotGenerateIds = cannotGenerateRuleIds(rows)
  for (const row of rows.filter((candidate) => candidate.notInDownload)) {
    const hasRejection = (choice: IncludeChoice) =>
      row.platforms.some((platformEntry) => platformEntry.leftOutReason !== null && platformEntry.includeChoice === choice)
    if (needsValueRuleIds.has(row.ruleId)) counts.needsValue += 1
    else if (hasRejection('all-versions')) counts.noMacosVersion += 1
    else if (hasRejection('user-settings')) counts.runAsSystem += 1
    else if (cannotGenerateIds.has(row.ruleId)) counts.cannotGenerate += 1
    else counts.couldNotLoad += 1
  }
  return counts
}

export type PlatformFilter = GeneratePlatformId | 'all'

export function matchesReviewFilter(
  row: { notes: readonly RuleNote[]; notInDownload: boolean; platformIds: readonly string[] },
  notesFilter: NotesFilter,
  platformFilter: PlatformFilter,
): boolean {
  return (platformFilter === 'all' || row.platformIds.includes(platformFilter)) && matchesRuleFilter(row, notesFilter)
}

export interface PlatformContextInput {
  chosenGroups: readonly PlatformGroup[]
  scopedRules: readonly ScopedRule[]
  coveredVersionsByPlatform: Readonly<Record<string, string[]>>
  vocabularyIndex: VocabularyIndex
  sources: GeneratorContext['sources']
  // Rule-platform keys, as the wizard stores them.
  includeAllVersionsKeys: readonly string[]
  includeUserSettingKeys: readonly string[]
  remediationPackaging: RemediationPackaging
}

// One generator context per chosen platform that has a rule in the run, each with that platform's own include choices.
export function platformContextsFor(input: PlatformContextInput): { group: PlatformGroup; context: GeneratorContext }[] {
  return input.chosenGroups
    .filter((group) => input.scopedRules.some((scopedRule) => scopedRule.platforms.some((platformEntry) => platformEntry.platformId === group.id)))
    .map((group) => ({
      group,
      context: {
        platform: group,
        coveredVersions: input.coveredVersionsByPlatform[group.id] ?? [],
        vocabularyIndex: input.vocabularyIndex,
        sources: input.sources,
        allVersionsRuleIds: new Set(ruleIdsOnPlatform(input.includeAllVersionsKeys, group.id)),
        includeUserSettingRuleIds: new Set(ruleIdsOnPlatform(input.includeUserSettingKeys, group.id)),
        remediationPackaging: input.remediationPackaging,
      },
    }))
}

// Seeds no chosen output can generate have no scope entry; the review lists them, left out, in the panel that seeds them.
export function unsupportedScopedRulesOf(scope: ScopeResult): ScopedRule[] {
  return scope.cannotGenerate.map(({ ruleId, groupKey }) => ({
    ruleId,
    placement: 'primary',
    groupKey,
    groupKeys: [groupKey],
    viaRelated: false,
    isSeed: true,
    supports: [],
    platforms: [],
    outputs: [],
    included: false,
  }))
}

function generatableOf(run: PlatformRun, output: GenerateOutput) {
  return run.plan.byOutput.find((outputPlan) => outputPlan.output === output)?.generatable ?? []
}

export function generatesMacosCompliance(runs: readonly PlatformRun[]): boolean {
  return runs.some((run) => run.group.intunePlatform === 'macos' && generatableOf(run, 'compliance').length > 0)
}

export function generatedCountByOutput(runs: readonly PlatformRun[], outputs: readonly GenerateOutput[]): { output: GenerateOutput; count: number }[] {
  return outputs.map((output) => ({ output, count: runs.reduce((sum, run) => sum + generatableOf(run, output).length, 0) }))
}

export function remediationPackageCountOf(runs: readonly PlatformRun[], packaging: RemediationPackaging, vocabularyIndex: VocabularyIndex): number {
  return runs.reduce((sum, run) => {
    const remediationRules = generatableOf(run, 'remediation')
    return sum + (remediationRules.length === 0 ? 0 : countRemediationPackages(remediationRules, packaging, vocabularyIndex, run.group))
  }, 0)
}
