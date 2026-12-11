import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useFetchedRules } from '../../hooks/useFetchedRules'
import { pluralize } from '../../lib/format'
import { mergedManualEntries, planDownload, resourceBreakdown, runDownloadFiles, type PlatformRun } from '../../logic/generate/downloadPlan'
import { GENERATE_OUTPUT_LABELS, type GenerateOutput, type GeneratePlatformId } from '../../logic/generate/platforms'
import { platformGroupById, rulePlatformKey } from '../../logic/platformGroups'
import {
  loadReleaseChecks,
  releaseCheckInputOf,
  releaseChecksFor,
  type ReleaseCheckInput,
  type ReleaseChecksResult,
} from '../../logic/generate/releaseChecks'
import {
  cannotGenerateRuleIds,
  generatedCountByOutput,
  generatesMacosCompliance,
  mergedRuleNotes,
  neededValuesOf,
  notInDownloadCounts,
  platformContextsFor,
  platformOutcomeOf,
  remediationPackageCountOf,
  reviewRowOf,
  unsupportedScopedRulesOf,
  type PlatformFilter,
  type ReviewRow,
} from '../../logic/generate/reviewRows'
import {
  SELECTED_RULES_GROUP,
  groupKeyParts,
  overrideForInclusion,
  scopedRuleRelation,
  type RuleOverride,
  type ScopedRule,
  type ScopeResult,
} from '../../logic/generate/scope'
import type { WizardChoices, WizardStep } from '../../logic/generate/wizardState'
import { buildGenerateChecks } from '../../logic/generateChecks'
import { displayWithOdvs, usableOdvValues } from '../../logic/odv'
import { ruleValueLabel } from '../../logic/generate/valueStep'
import { termLabel } from '../../logic/vocabulary'
import { bundleContentHash, bundleFileName } from '../../logic/bundleHash'
import { buildZip, type BundleFile } from '../../logic/zipBundle'
import { useRuleMappings } from '../../state/mappingsContext'
import { useSelectionStore } from '../../state/selectionStore'
import { useVocabularyIndex } from '../../state/vocabularyContext'
import type { ManifestSource } from '../../types/library'
import { Button } from '@/components/ui/button'
import { groupCoverageControls } from '../../logic/generate/coverageSummary'
import { coveringChips } from '../../logic/generate/coveringChips'
import type { FrameworkOption } from '../../logic/generate/frameworkCatalog'
import { matchesNotesFilter, notInDownloadReasons, rulesWithWarningIds, type NotesFilter } from '../../logic/generate/ruleNotes'
import { ChecksStatusLine } from './ChecksStatusLine'
import { LoadingIndicator } from './LoadingIndicator'
import { LinkedFrameworkPanel } from './LinkedFrameworkPanel'
import { CoverageSummarySheet } from './CoverageSummarySheet'
import { CoveringChips } from './CoveringChips'
import { ReviewSidePanel } from './ReviewSidePanel'
import { includeChoiceOn } from './reviewRuleOutputs'
import { ScopeGroupPanel, type ReviewRuleView } from './ScopeGroupPanel'
import { WizardFooter } from './WizardFooter'

const NO_RELEASE_CHECKS: ReleaseChecksResult = { customChanges: [], newestReleaseChanges: [], historyUnavailableSourceLabels: [] }

export interface ReviewStepProps {
  progress: ReactNode
  scope: ScopeResult
  outputs: readonly GenerateOutput[]
  platforms: readonly GeneratePlatformId[]
  mode: WizardChoices['mode']
  frameworks: readonly string[]
  benchmarks: readonly string[]
  selectedCount: number
  frameworkOptions: readonly FrameworkOption[]
  ruleCountByBenchmark: ReadonlyMap<string, ReadonlyMap<string, number>>
  followRelated: boolean
  disabledLinkedGroups: readonly string[]
  // Every per-rule choice is keyed by rulePlatformKey, so each platform keeps its own.
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  includeAllVersionsRuleIds: readonly string[]
  includeUserSettingRuleIds: readonly string[]
  remediationPackaging: WizardChoices['remediationPackaging']
  benchmarkLabels: ReadonlyMap<string, string>
  sources: ManifestSource[]
  coveredVersionsByPlatform: Readonly<Record<string, string[]>>
  hasValueStep: boolean
  onSetStep: (step: WizardStep) => void
  onSetRuleOverride: (key: string, override: RuleOverride | null) => void
  onSetIncludeAllVersions: (key: string, include: boolean) => void
  onSetIncludeUserSettings: (key: string, include: boolean) => void
  onSetLinkedGroupEnabled: (groupKey: string, enabled: boolean) => void
}

async function saveZip(files: BundleFile[]): Promise<void> {
  const zipBytes = buildZip(files)
  const fileName = bundleFileName(new Date(), await bundleContentHash(files))
  const url = URL.createObjectURL(new Blob([zipBytes as BlobPart], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  // Revoking synchronously can cancel the download in some browsers before
  // it has read the blob.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function SectionHeading({ children }: { children: string }) {
  return <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{children}</h3>
}

const NOTHING_TO_DOWNLOAD_REASON = 'Nothing to download: every rule is unticked, still needs a value, or has a warning.'

export function ReviewStep(props: ReviewStepProps) {
  const { scope, outputs, platforms, mode, benchmarks, ruleOverrides, includeAllVersionsRuleIds, includeUserSettingRuleIds, remediationPackaging, benchmarkLabels, sources, coveredVersionsByPlatform, hasValueStep } = props
  const { rowsById } = useRuleMappings()
  const vocabularyIndex = useVocabularyIndex()
  const selections = useSelectionStore((store) => store.selections)
  const chosenGroups = useMemo(() => platforms.map(platformGroupById), [platforms])
  const isSeveralPlatforms = chosenGroups.length > 1
  const labelByPlatform = new Map(chosenGroups.map((group) => [group.id, group.label]))
  const labelOf = (platformId: string) => labelByPlatform.get(platformId) ?? platformId

  const scopedRules = useMemo(() => [...scope.primary, ...scope.linked], [scope])
  // Every listed rule is loaded, switched on or not, so ticking one never fetches again.
  const refs = useMemo(
    () => [...scopedRules.map((scopedRule) => scopedRule.ruleId), ...scope.anchorIds].flatMap((ruleId) => rowsById.get(ruleId)?.ref ?? []),
    [scopedRules, scope.anchorIds, rowsById],
  )
  const fetched = useFetchedRules(refs, true)
  const fetchedRules = useMemo(() => (fetched.status === 'ready' ? [...fetched.rulesById.values()] : null), [fetched])
  const platformContexts = useMemo(
    () =>
      platformContextsFor({
        chosenGroups,
        scopedRules,
        coveredVersionsByPlatform,
        vocabularyIndex,
        sources,
        includeAllVersionsKeys: includeAllVersionsRuleIds,
        includeUserSettingKeys: includeUserSettingRuleIds,
        remediationPackaging,
      }),
    [chosenGroups, scopedRules, coveredVersionsByPlatform, vocabularyIndex, sources, includeAllVersionsRuleIds, includeUserSettingRuleIds, remediationPackaging],
  )

  const runs = useMemo((): PlatformRun[] | null => {
    if (fetchedRules === null) return null
    const rulesById = new Map(fetchedRules.map(({ rule }) => [rule.id, rule]))
    return platformContexts.map(({ group, context }) => ({
      group,
      context,
      plan: planDownload({ scope, outputs, platform: group.id, rulesById, anchorRulesById: rulesById, selections, context }),
    }))
  }, [fetchedRules, platformContexts, scope, outputs, selections])
  const outcomes = useMemo(() => (runs === null ? null : runs.map((run) => platformOutcomeOf(run.group, run.plan))), [runs])

  const releaseCheckInput = useMemo(() => (fetchedRules === null ? null : releaseCheckInputOf(fetchedRules)), [fetchedRules])
  const [loadedReleaseChecks, setLoadedReleaseChecks] = useState<{ forInput: ReleaseCheckInput; result: ReleaseChecksResult } | null>(null)
  useEffect(() => {
    if (releaseCheckInput === null) return
    let cancelled = false
    loadReleaseChecks(releaseCheckInput, sources, vocabularyIndex).then((result) => {
      if (!cancelled) setLoadedReleaseChecks({ forInput: releaseCheckInput, result })
    })
    return () => {
      cancelled = true
    }
  }, [releaseCheckInput, sources, vocabularyIndex])
  // A result loaded for a previous set of rules is never shown as current.
  const releaseChecks = loadedReleaseChecks !== null && loadedReleaseChecks.forInput === releaseCheckInput ? loadedReleaseChecks.result : null

  const unsupportedScopedRules = useMemo(() => unsupportedScopedRulesOf(scope), [scope])
  const rowById = useMemo(() => {
    const unsupportedById = new Map(scope.cannotGenerate.map((unsupported) => [unsupported.ruleId, unsupported]))
    const labels = new Map(chosenGroups.map((group) => [group.id, group.label]))
    return new Map<string, ReviewRow>(
      [...scopedRules, ...unsupportedScopedRules].map((scopedRule) => [
        scopedRule.ruleId,
        reviewRowOf({ scopedRule, outcomes, labelOf: (platformId) => labels.get(platformId) ?? platformId, ruleOverrides, unsupported: unsupportedById.get(scopedRule.ruleId) }),
      ]),
    )
  }, [scope, scopedRules, unsupportedScopedRules, chosenGroups, outcomes, ruleOverrides])
  const rows = [...rowById.values()]

  const neededValues = outcomes === null ? [] : neededValuesOf(outcomes)
  // Only rules listed as rows: an anchor control is never a row, so notes on it would have nowhere to show.
  const checkedRuleIds = new Set(scopedRules.filter((scopedRule) => scopedRule.included).map((scopedRule) => scopedRule.ruleId))
  const skippedCustomChanges = (fetchedRules ?? [])
    .filter(({ rule, overlaid }) => checkedRuleIds.has(rule.id) && overlaid.skipped.length > 0)
    .map(({ rule, overlaid }) => ({ ruleId: rule.id, title: rule.title, skipped: overlaid.skipped }))
  // Checks about the rule itself, on every platform; each platform's own checks come from its plan.
  // Rules missing an organisation value are a warning, never a block: the rest still downloads.
  const neutralChecks = buildGenerateChecks({
    needsValue: neededValues,
    cannotGenerate: scope.cannotGenerate.map(({ ruleId, reason }) => ({ id: ruleId, title: rowsById.get(ruleId)?.title ?? ruleId, reason })),
    noMacosVersion: [],
    includedForAllVersions: [],
    leftOutAsSystem: [],
    includedAsSystem: [],
    skippedCustomChanges,
    ...releaseChecksFor(releaseChecks ?? NO_RELEASE_CHECKS, checkedRuleIds),
  })
  const severalPlatformRuleIds = new Set(scopedRules.filter((scopedRule) => scopedRule.platforms.length > 1).map((scopedRule) => scopedRule.ruleId))
  const { byRule: notesByRule, general: generalChecks } = mergedRuleNotes({ outcomes: outcomes ?? [], neutralChecks, severalPlatformRuleIds })
  const [notesFilter, setNotesFilter] = useState<NotesFilter>('all')
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all')
  // A platform unticked since the filter was set no longer narrows anything.
  const shownPlatformFilter = platformFilter === 'all' || platforms.includes(platformFilter) ? platformFilter : 'all'

  // The warnings filter shows every rule with a warning note, which includes the can't-be-generated ones;
  // the two summary lines split that total so no rule is counted twice.
  const cannotGenerateIds = cannotGenerateRuleIds(rows)
  const actionableWarningRuleCount = [...rulesWithWarningIds(notesByRule)].filter((ruleId) => !cannotGenerateIds.has(ruleId)).length

  const needsValueIds = new Set(neededValues.map((note) => note.id))
  const includeChoiceStore = {
    allVersionsKeys: includeAllVersionsRuleIds,
    userSettingKeys: includeUserSettingRuleIds,
    onSetAllVersions: props.onSetIncludeAllVersions,
    onSetUserSettings: props.onSetIncludeUserSettings,
  }

  const viewOf = (scopedRule: ScopedRule): ReviewRuleView => {
    const fetchedRule = fetched.status === 'ready' ? fetched.rulesById.get(scopedRule.ruleId) : undefined
    const rule = fetchedRule?.rule
    const usableValues = rule === undefined ? {} : usableOdvValues(rule, selections[scopedRule.ruleId]?.odvValues ?? {})
    const valueText = Object.values(usableValues).map(String).join(', ')
    const row = rowById.get(scopedRule.ruleId)
    return {
      scopedRule,
      ruleRef: fetchedRule?.ref,
      title: displayWithOdvs(rule?.title ?? rowsById.get(scopedRule.ruleId)?.title ?? scopedRule.ruleId, usableValues),
      relation: scopedRuleRelation(scopedRule),
      needsValue: needsValueIds.has(scopedRule.ruleId),
      valueChip: rule !== undefined && rule.odvs.length > 0 && valueText !== '' ? valueText : null,
      valueEditor:
        fetchedRule !== undefined && fetchedRule.rule.odvs.length > 0
          ? {
              ruleRef: fetchedRule.ref,
              rule: fetchedRule.rule,
              valueLabel: ruleValueLabel(fetchedRule.rule, selections[scopedRule.ruleId]?.odvValues ?? {}, vocabularyIndex),
            }
          : undefined,
      notes: notesByRule.get(scopedRule.ruleId) ?? [],
      leftOutReasons: row?.leftOutReasons ?? [],
      notInDownload: row?.notInDownload ?? false,
      platforms: (row?.platforms ?? []).map((platformRow) => ({
        platformId: platformRow.platformId,
        label: platformRow.label,
        inDownload: platformRow.inDownload,
        removedByYou: platformRow.removedByYou,
        outputs: platformRow.outputs,
        leftOutReason: platformRow.leftOutReason,
        includeChoice: includeChoiceOn(scopedRule.ruleId, platformRow, includeChoiceStore),
      })),
      platformPills: isSeveralPlatforms ? (row?.platformIds ?? []).map(labelOf) : [],
      platformIds: row?.platformIds ?? [],
    }
  }
  const viewsIn = (rules: readonly ScopedRule[], groupKey: string) => rules.filter((scopedRule) => scopedRule.groupKey === groupKey).map(viewOf)
  const primaryRules = [...scope.primary, ...unsupportedScopedRules]
  const primaryGroupKeys = [...new Set(primaryRules.map((scopedRule) => scopedRule.groupKey))]
  const benchmarkLabel = (benchmark: string) => benchmarkLabels.get(benchmark) ?? termLabel(vocabularyIndex, 'benchmarks', benchmark)
  const primaryLabel = (groupKey: string) => {
    if (groupKey === SELECTED_RULES_GROUP) return 'Your selected rules'
    const { framework, benchmark } = groupKeyParts(groupKey)
    return benchmark === null ? termLabel(vocabularyIndex, 'sources', framework) : benchmarkLabel(benchmark)
  }

  // A rule ticked back in on a platform may turn out to list no macOS version; it is then included for all versions
  // straight away, so one tick does what the user meant instead of leaving a second, blocked tick to make.
  const [justTicked, setJustTicked] = useState<readonly { ruleId: string; platformId: string }[]>([])
  const { onSetIncludeAllVersions } = props
  useEffect(() => {
    if (outcomes === null || justTicked.length === 0) return
    for (const { ruleId, platformId } of justTicked) {
      const outcome = outcomes.find((candidate) => candidate.platformId === platformId)
      if (outcome?.rejectedById.get(ruleId)?.includeChoice === 'all-versions') onSetIncludeAllVersions(rulePlatformKey(ruleId, platformId), true)
    }
    setJustTicked([])
  }, [outcomes, justTicked, onSetIncludeAllVersions])

  const rowProps = {
    outputs,
    onSetIncluded: (scopedRule: ScopedRule, platformId: string, included: boolean) => {
      const platformEntry = scopedRule.platforms.find((candidate) => candidate.platformId === platformId)
      if (included && platformEntry?.included === false) setJustTicked([...justTicked, { ruleId: scopedRule.ruleId, platformId }])
      props.onSetRuleOverride(rulePlatformKey(scopedRule.ruleId, platformId), overrideForInclusion(scopedRule, included, props.disabledLinkedGroups))
    },
    onChangeValues: hasValueStep ? () => props.onSetStep('values') : undefined,
    notesFilter,
    platformFilter: shownPlatformFilter,
    highlightedBenchmarkLabels: new Set(benchmarks.map(benchmarkLabel)),
  }

  const generatedIds = new Set(outcomes?.flatMap((outcome) => [...outcome.generatedRuleIds]) ?? [])
  const notInDownloadText = notInDownloadReasons(notInDownloadCounts(rows, needsValueIds))
  const countsTowardsTotal = (scopedRule: ScopedRule) => scopedRule.included && (outcomes === null || generatedIds.has(scopedRule.ruleId))
  const countedRules = scopedRules.filter(countsTowardsTotal)
  const totals = {
    total: outcomes === null ? scope.counts.total : generatedIds.size,
    fromYourFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'primary').length,
    fromLinkedFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'linked').length,
    removed: scopedRules.filter((scopedRule) => !scopedRule.included).length,
    leftOut: rows.filter((row) => row.notInDownload).length,
    frameworkCount: new Set(countedRules.map((scopedRule) => scopedRule.groupKey)).size,
  }
  const remediationPackageCount = useMemo(
    () => (runs === null || !outputs.includes('remediation') ? null : remediationPackageCountOf(runs, remediationPackaging, vocabularyIndex)),
    [runs, outputs, remediationPackaging, vocabularyIndex],
  )
  const resourceBreakdownByPlatform = useMemo(() => {
    if (runs === null) return null
    const breakdownByPlatform = new Map(resourceBreakdown(runs, outputs).map((platformBreakdown) => [platformBreakdown.platformId, platformBreakdown]))
    // A chosen platform with no rule in the run has no run, but it still gets its (empty) group.
    return chosenGroups.map((group) => breakdownByPlatform.get(group.id) ?? { platformId: group.id, label: group.label, items: [] })
  }, [runs, outputs, chosenGroups])
  const hasNothingToDownload = runs !== null && generatedIds.size === 0
  const downloadAction = {
    disabled: runs === null || hasNothingToDownload,
    onClick: () => {
      if (runs !== null) void saveZip(runDownloadFiles(runs))
    },
  }

  const failedCount = fetched.status === 'ready' ? fetched.failedRuleIds.size : 0
  const noAutomaticFixCount = outputs.includes('remediation')
    ? countedRules.filter((scopedRule) => scopedRule.outputs.includes('compliance') && !scopedRule.outputs.includes('remediation')).length
    : 0
  const notes: ReactNode[] = [
    ...(noAutomaticFixCount > 0
      ? [`${pluralize(noAutomaticFixCount, 'rule has', 'rules have')} no automatic fix, so they're only in the compliance policy.`]
      : []),
    ...(failedCount > 0 ? [`${pluralize(failedCount, 'rule', 'rules')} could not be loaded and ${failedCount === 1 ? 'is' : 'are'} left out.`] : []),
  ]

  const coverageGroups = useMemo(() => groupCoverageControls(runs === null ? [] : mergedManualEntries(runs), sources), [runs, sources])
  const chips = coveringChips({
    mode,
    selectedCount: props.selectedCount,
    frameworks: props.frameworks,
    benchmarks,
    options: props.frameworkOptions,
    benchmarkRuleCounts: props.ruleCountByBenchmark,
  })
  const yourFrameworksLabel = mode === 'selected' ? 'Your selected rules' : chips.length === 1 ? chips[0].label : 'Your frameworks'

  return (
    <>
      <main className="relative flex-1 space-y-6 overflow-y-auto px-4 py-6">
        {props.progress}
        <section className="space-y-6">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">Review &amp; download</h2>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-panel px-4 py-3 text-sm">
              <span className="text-muted-foreground">Creating</span>
              {outputs.map((output) => (
                <span key={output} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {GENERATE_OUTPUT_LABELS[output]}
                </span>
              ))}
              <span className="text-muted-foreground">for</span>
              {chosenGroups.map((group) => (
                <span key={group.id} data-testid="review-platform" className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {group.label}
                </span>
              ))}
              <span className="text-muted-foreground">covering</span>
              <CoveringChips chips={chips} />
              <Button type="button" variant="link" size="sm" className="ml-auto h-auto px-0" onClick={() => props.onSetStep('cover')}>
                Change
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-w-0 space-y-6">
              <div className="space-y-3">
                <SectionHeading>{mode === 'selected' ? 'Your selection' : 'Your frameworks'}</SectionHeading>
                {primaryGroupKeys.length === 0 && <p className="text-sm text-muted-foreground">No rules come directly from your choices.</p>}
                {primaryGroupKeys.map((groupKey) => (
                  <ScopeGroupPanel
                    key={groupKey}
                    label={primaryLabel(groupKey)}
                    platformLabel={isSeveralPlatforms ? null : (chosenGroups[0]?.label ?? null)}
                    rules={viewsIn(primaryRules, groupKey)}
                    {...rowProps}
                  />
                ))}
              </div>

              <div className="space-y-3">
                <SectionHeading>Also covered by linked frameworks</SectionHeading>
                {scope.linkedGroups.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No linked frameworks for this selection.
                    {!props.followRelated && " Turn on 'Also follow related rules' in step 2 to include looser matches."}
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      These frameworks share controls with your selection. Turn a whole framework off, or open it to drop single rules.
                    </p>
                    {scope.linkedGroups.map((group) => (
                      <LinkedFrameworkPanel
                        key={group.groupKey}
                        group={group}
                        label={termLabel(vocabularyIndex, 'sources', group.groupKey)}
                        rules={viewsIn(scope.linked, group.groupKey)}
                        onSetEnabled={(enabled) => props.onSetLinkedGroupEnabled(group.groupKey, enabled)}
                        {...rowProps}
                      />
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* lg:mt-7 is the section heading (16px line + 12px gap), so this box starts level with the first panel. */}
            <div className="lg:sticky lg:top-0 lg:mt-7 lg:self-start">
              <ReviewSidePanel
                totals={totals}
                loadProgress={fetched.status === 'loading' ? fetched : null}
                yourFrameworksLabel={yourFrameworksLabel}
                notInDownloadReasons={notInDownloadText}
                onShowNotInDownload={() => setNotesFilter('not-in-download')}
                outputCounts={generatedCountByOutput(runs ?? [], outputs)}
                remediationPackageCount={remediationPackageCount}
                resourceBreakdown={resourceBreakdownByPlatform}
                coverageSummary={<CoverageSummarySheet groups={coverageGroups} />}
                showsMacosComplianceGuide={generatesMacosCompliance(runs ?? [])}
                checksLine={
                  <ChecksStatusLine
                    pending={releaseChecks === null}
                    rulesNeedingValueCount={needsValueIds.size}
                    rulesWithNotesCount={[...notesByRule.values()].filter((notes) => matchesNotesFilter(notes, 'notes')).length}
                    warningRuleCount={actionableWarningRuleCount}
                    cannotGenerateCount={cannotGenerateIds.size}
                    generalChecks={generalChecks}
                    notesFilter={notesFilter}
                    onSetNotesFilter={setNotesFilter}
                    platformChoices={chosenGroups.map((group) => ({ platformId: group.id, label: group.label }))}
                    platformFilter={shownPlatformFilter}
                    onSetPlatformFilter={setPlatformFilter}
                  />
                }
                download={downloadAction}
                nothingToDownloadReason={hasNothingToDownload ? NOTHING_TO_DOWNLOAD_REASON : null}
                notes={notes}
              />
            </div>
          </div>
        </section>
      </main>
      <WizardFooter
        left={
          <Button variant="ghost" onClick={() => props.onSetStep(hasValueStep ? 'values' : 'cover')}>
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
        }
        hint={
          <span className="lg:hidden">
            {runs === null ? (
              <LoadingIndicator layout="inline" label="Loading rules…" />
            ) : hasNothingToDownload ? (
              NOTHING_TO_DOWNLOAD_REASON
            ) : (
              `${pluralize(totals.total, 'rule', 'rules')} ready`
            )}
          </span>
        }
        primary={{ label: 'Download (.zip)', ...downloadAction, className: 'lg:hidden' }}
      />
    </>
  )
}
