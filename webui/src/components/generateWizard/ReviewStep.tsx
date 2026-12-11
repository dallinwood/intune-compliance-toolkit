import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useFetchedRules } from '../../hooks/useFetchedRules'
import { pluralize } from '../../lib/format'
import { downloadFiles, planDownload, type CannotGenerateNote } from '../../logic/generate/downloadPlan'
import { GENERATE_OUTPUT_LABELS, type GenerateOutput, type GeneratePlatformId } from '../../logic/generate/platforms'
import { platformGroupById } from '../../logic/platformGroups'
import {
  loadReleaseChecks,
  releaseCheckInputOf,
  releaseChecksFor,
  type ReleaseCheckInput,
  type ReleaseChecksResult,
} from '../../logic/generate/releaseChecks'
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
import { countRemediationPackages } from '../../logic/generate/remediationPackages'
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
import { matchesNotesFilter, notInDownloadReasons, ruleNotes, rulesWithWarningIds, type NotesFilter } from '../../logic/generate/ruleNotes'
import { ChecksStatusLine } from './ChecksStatusLine'
import { LoadingIndicator } from './LoadingIndicator'
import { LinkedFrameworkPanel } from './LinkedFrameworkPanel'
import { CoverageSummarySheet } from './CoverageSummarySheet'
import { CoveringChips } from './CoveringChips'
import { ReviewSidePanel } from './ReviewSidePanel'
import type { RuleIncludeChoice } from './RuleNoteIcon'
import { ScopeGroupPanel, type ReviewRuleView } from './ScopeGroupPanel'
import { WizardFooter } from './WizardFooter'

const NO_RELEASE_CHECKS: ReleaseChecksResult = { customChanges: [], newestReleaseChanges: [], historyUnavailableSourceLabels: [] }

export interface ReviewStepProps {
  progress: ReactNode
  scope: ScopeResult
  outputs: readonly GenerateOutput[]
  platform: GeneratePlatformId
  mode: WizardChoices['mode']
  frameworks: readonly string[]
  benchmarks: readonly string[]
  selectedCount: number
  frameworkOptions: readonly FrameworkOption[]
  ruleCountByBenchmark: ReadonlyMap<string, ReadonlyMap<string, number>>
  followRelated: boolean
  disabledLinkedGroups: readonly string[]
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  includeAllVersionsRuleIds: readonly string[]
  includeUserSettingRuleIds: readonly string[]
  remediationPackaging: WizardChoices['remediationPackaging']
  benchmarkLabels: ReadonlyMap<string, string>
  sources: ManifestSource[]
  coveredVersions: string[]
  hasValueStep: boolean
  onSetStep: (step: WizardStep) => void
  onSetRuleOverride: (ruleId: string, override: RuleOverride | null) => void
  onSetIncludeAllVersions: (ruleId: string, include: boolean) => void
  onSetIncludeUserSettings: (ruleId: string, include: boolean) => void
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
  const { scope, outputs, platform, mode, benchmarks, ruleOverrides, includeAllVersionsRuleIds, includeUserSettingRuleIds, remediationPackaging, benchmarkLabels, sources, coveredVersions, hasValueStep } = props
  const { rowsById } = useRuleMappings()
  const vocabularyIndex = useVocabularyIndex()
  const selections = useSelectionStore((store) => store.selections)
  const platformGroup = platformGroupById(platform)
  const platformLabel = platformGroup.label

  const scopedRules = useMemo(() => [...scope.primary, ...scope.linked], [scope])
  // Every listed rule is loaded, switched on or not, so ticking one never fetches again.
  const refs = useMemo(
    () => [...scopedRules.map((scopedRule) => scopedRule.ruleId), ...scope.anchorIds].flatMap((ruleId) => rowsById.get(ruleId)?.ref ?? []),
    [scopedRules, scope.anchorIds, rowsById],
  )
  const fetched = useFetchedRules(refs, true)
  const fetchedRules = useMemo(() => (fetched.status === 'ready' ? [...fetched.rulesById.values()] : null), [fetched])
  const context = useMemo(
    () => ({ platform: platformGroup, coveredVersions, vocabularyIndex, sources, allVersionsRuleIds: new Set(includeAllVersionsRuleIds),
      includeUserSettingRuleIds: new Set(includeUserSettingRuleIds),
      remediationPackaging,
    }),
    [platformGroup, coveredVersions, vocabularyIndex, sources, includeAllVersionsRuleIds, includeUserSettingRuleIds, remediationPackaging],
  )

  const plan = useMemo(() => {
    if (fetchedRules === null) return null
    const rulesById = new Map(fetchedRules.map(({ rule }) => [rule.id, rule]))
    return planDownload({ scope, outputs, platform, rulesById, anchorRulesById: rulesById, selections, context })
  }, [fetchedRules, scope, outputs, platform, selections, context])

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

  const generatedIds = new Set(plan?.byOutput.flatMap((outputPlan) => outputPlan.generatable.map((rule) => rule.id)) ?? [])
  const rejectedById = useMemo(() => {
    const generatedRuleIds = new Set(plan?.byOutput.flatMap((outputPlan) => outputPlan.generatable.map((rule) => rule.id)) ?? [])
    const rejected = new Map<string, CannotGenerateNote>()
    for (const note of plan?.byOutput.flatMap((outputPlan) => outputPlan.cannotGenerate) ?? []) {
      if (!generatedRuleIds.has(note.id)) rejected.set(note.id, note)
    }
    return rejected
  }, [plan])
  const rejectedNotes = [...rejectedById.values()]
  const noMacosVersion = rejectedNotes.filter((note) => note.includeChoice === 'all-versions')
  const leftOutAsSystem = rejectedNotes.filter((note) => note.includeChoice === 'user-settings')
  const cannotGenerate = [
    ...scope.cannotGenerate.map(({ ruleId, reason }) => ({ id: ruleId, title: rowsById.get(ruleId)?.title ?? ruleId, reason })),
    ...rejectedNotes.filter((note) => note.includeChoice === null),
  ]

  // Only rules listed as rows: an anchor control is never a row, so notes on it would have nowhere to show.
  const checkedRuleIds = new Set(scopedRules.filter((scopedRule) => scopedRule.included).map((scopedRule) => scopedRule.ruleId))
  const skippedCustomChanges = (fetchedRules ?? [])
    .filter(({ rule, overlaid }) => checkedRuleIds.has(rule.id) && overlaid.skipped.length > 0)
    .map(({ rule, overlaid }) => ({ ruleId: rule.id, title: rule.title, skipped: overlaid.skipped }))
  // Rules missing an organisation value are a warning, never a block: the rest still downloads.
  const checks = buildGenerateChecks({
    needsValue: plan?.needsValue ?? [],
    cannotGenerate,
    noMacosVersion,
    includedForAllVersions: plan?.includedForAllVersions ?? [],
    leftOutAsSystem,
    includedAsSystem: plan?.includedAsSystem ?? [],
    skippedCustomChanges,
    ...releaseChecksFor(releaseChecks ?? NO_RELEASE_CHECKS, checkedRuleIds),
  })

  const { byRule: notesByRule, general: generalChecks } = ruleNotes(checks)
  const [notesFilter, setNotesFilter] = useState<NotesFilter>('all')

  // The warnings filter shows every rule with a warning note, which includes the can't-be-generated ones;
  // the two summary lines split that total so no rule is counted twice.
  const cannotGenerateIds = new Set(cannotGenerate.map((note) => note.id))
  const actionableWarningRuleCount = [...rulesWithWarningIds(notesByRule)].filter((ruleId) => !cannotGenerateIds.has(ruleId)).length

  const needsValueIds = new Set(plan?.needsValue.map((note) => note.id) ?? [])
  const includedForAllVersionsIds = new Set(plan?.includedForAllVersions.map((rule) => rule.id) ?? [])
  const includedAsSystemIds = new Set(plan?.includedAsSystem.map((rule) => rule.id) ?? [])
  const allVersionsChoice = (ruleId: string): RuleIncludeChoice => ({
    kind: 'all-versions',
    included: includeAllVersionsRuleIds.includes(ruleId),
    onSetIncluded: (include: boolean) => props.onSetIncludeAllVersions(ruleId, include),
  })
  const userSettingsChoice = (ruleId: string): RuleIncludeChoice => ({
    kind: 'user-settings',
    included: includeUserSettingRuleIds.includes(ruleId),
    onSetIncluded: (include: boolean) => props.onSetIncludeUserSettings(ruleId, include),
  })
  const includeChoiceOf = (ruleId: string): RuleIncludeChoice | undefined => {
    const choice = rejectedById.get(ruleId)?.includeChoice
    if (includedForAllVersionsIds.has(ruleId) || choice === 'all-versions') return allVersionsChoice(ruleId)
    if (includedAsSystemIds.has(ruleId) || choice === 'user-settings') return userSettingsChoice(ruleId)
    return undefined
  }
  // Seeds no chosen output can generate have no scope entry; they are listed, left out, in the panel that seeds them.
  const unsupportedScopedRules: ScopedRule[] = scope.cannotGenerate.map(({ ruleId, groupKey }) => ({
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
  const unsupportedReasons = new Map(scope.cannotGenerate.map(({ ruleId, reason }) => [ruleId, reason]))
  // "Can't be generated" is kept for rules nothing can bring into the download.
  const leftOutReasonOf = (ruleId: string): string | null => {
    const rejected = rejectedById.get(ruleId)
    if (rejected?.includeChoice === 'all-versions') return "Left out: mSCP doesn't list which macOS versions this rule applies to."
    if (rejected?.includeChoice === 'user-settings') return `Left out: ${rejected.reason}`
    const reason = rejected?.reason ?? unsupportedReasons.get(ruleId)
    return reason === undefined ? null : `Can't be generated: ${reason}`
  }

  const unsupportedRuleIds = new Set(unsupportedScopedRules.map((scopedRule) => scopedRule.ruleId))
  // Listed rows the download lacks, apart from ones the user unticked; the side panel's count and the filter both use this.
  const isNotInDownload = (scopedRule: ScopedRule) =>
    unsupportedRuleIds.has(scopedRule.ruleId) || (plan !== null && scopedRule.included && !generatedIds.has(scopedRule.ruleId))

  const viewOf = (scopedRule: ScopedRule): ReviewRuleView => {
    const fetchedRule = fetched.status === 'ready' ? fetched.rulesById.get(scopedRule.ruleId) : undefined
    const rule = fetchedRule?.rule
    const usableValues = rule === undefined ? {} : usableOdvValues(rule, selections[scopedRule.ruleId]?.odvValues ?? {})
    const valueText = Object.values(usableValues).map(String).join(', ')
    return {
      scopedRule,
      ruleRef: fetchedRule?.ref,
      title: displayWithOdvs(rule?.title ?? rowsById.get(scopedRule.ruleId)?.title ?? scopedRule.ruleId, usableValues),
      relation: scopedRuleRelation(scopedRule),
      removedByYou: ruleOverrides[scopedRule.ruleId] === 'exclude',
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
      leftOutReason: leftOutReasonOf(scopedRule.ruleId),
      notInDownload: isNotInDownload(scopedRule),
      includeChoice: includeChoiceOf(scopedRule.ruleId),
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

  // A rule ticked back in may turn out to list no macOS version; it is then included for all versions straight away,
  // so one tick does what the user meant instead of leaving a second, blocked tick to make.
  const [justTickedRuleIds, setJustTickedRuleIds] = useState<ReadonlySet<string>>(new Set())
  const { onSetIncludeAllVersions } = props
  useEffect(() => {
    if (plan === null || justTickedRuleIds.size === 0) return
    justTickedRuleIds.forEach((ruleId) => {
      if (rejectedById.get(ruleId)?.includeChoice === 'all-versions') onSetIncludeAllVersions(ruleId, true)
    })
    setJustTickedRuleIds(new Set())
  }, [plan, rejectedById, justTickedRuleIds, onSetIncludeAllVersions])

  const rowProps = {
    outputs,
    onSetIncluded: (scopedRule: ScopedRule, included: boolean) => {
      if (included && !scopedRule.included) setJustTickedRuleIds(new Set([...justTickedRuleIds, scopedRule.ruleId]))
      props.onSetRuleOverride(scopedRule.ruleId, overrideForInclusion(scopedRule, included, props.disabledLinkedGroups))
    },
    onChangeValues: hasValueStep ? () => props.onSetStep('values') : undefined,
    notesFilter,
    highlightedBenchmarkLabels: new Set(benchmarks.map(benchmarkLabel)),
  }

  const notInDownloadRules = [...scopedRules, ...unsupportedScopedRules].filter(isNotInDownload)
  const needsValueCount = notInDownloadRules.filter((scopedRule) => needsValueIds.has(scopedRule.ruleId)).length
  const noMacosVersionCount = notInDownloadRules.filter((scopedRule) => rejectedById.get(scopedRule.ruleId)?.includeChoice === 'all-versions').length
  const runAsSystemCount = notInDownloadRules.filter((scopedRule) => rejectedById.get(scopedRule.ruleId)?.includeChoice === 'user-settings').length
  const cannotGenerateCount = notInDownloadRules.filter((scopedRule) => cannotGenerateIds.has(scopedRule.ruleId)).length
  const notInDownloadText = notInDownloadReasons({
    needsValue: needsValueCount,
    noMacosVersion: noMacosVersionCount,
    runAsSystem: runAsSystemCount,
    cannotGenerate: cannotGenerateCount,
    couldNotLoad: notInDownloadRules.length - needsValueCount - noMacosVersionCount - runAsSystemCount - cannotGenerateCount,
  })
  const countsTowardsTotal = (scopedRule: ScopedRule) => scopedRule.included && (plan === null || generatedIds.has(scopedRule.ruleId))
  const countedRules = scopedRules.filter(countsTowardsTotal)
  const totals = {
    total: plan?.ruleCount ?? scope.counts.total,
    fromYourFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'primary').length,
    fromLinkedFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'linked').length,
    removed: scopedRules.filter((scopedRule) => !scopedRule.included).length,
    leftOut: notInDownloadRules.length,
    frameworkCount: new Set(countedRules.map((scopedRule) => scopedRule.groupKey)).size,
  }
  const remediationRules = plan?.byOutput.find((outputPlan) => outputPlan.output === 'remediation')?.generatable
  const remediationPackageCount = useMemo(
    () => (remediationRules === undefined ? null : countRemediationPackages(remediationRules, remediationPackaging, vocabularyIndex, platformGroup)),
    [remediationRules, remediationPackaging, vocabularyIndex, platformGroup],
  )
  const hasNothingToDownload = plan !== null && plan.ruleCount === 0
  const downloadAction = {
    disabled: plan === null || hasNothingToDownload,
    onClick: () => {
      if (plan !== null) void saveZip(downloadFiles(plan, context))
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

  const coverageGroups = useMemo(() => groupCoverageControls(plan?.manual ?? [], sources), [plan, sources])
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
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{platformLabel}</span>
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
                    platformLabel={platformLabel}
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
                outputCounts={outputs.map((output) => ({
                  output,
                  count: plan?.byOutput.find((outputPlan) => outputPlan.output === output)?.generatable.length ?? 0,
                }))}
                remediationPackageCount={remediationPackageCount}
                coverageSummary={<CoverageSummarySheet groups={coverageGroups} />}
                showsMacosComplianceGuide={
                  platform === 'macos' && (plan?.byOutput.find((outputPlan) => outputPlan.output === 'compliance')?.generatable.length ?? 0) > 0
                }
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
            {plan === null ? (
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
