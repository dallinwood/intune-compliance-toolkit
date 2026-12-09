import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useFetchedRules } from '../../hooks/useFetchedRules'
import { pluralize } from '../../lib/format'
import { downloadFiles, planDownload, type DownloadPlanRuleNote } from '../../logic/generate/downloadPlan'
import { GENERATE_OUTPUT_LABELS, platformById, type GenerateOutput, type GeneratePlatformId } from '../../logic/generate/platforms'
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
import { upstreamRuleId } from '../../logic/ruleDisplay'
import { termLabel } from '../../logic/vocabulary'
import { buildZip, type BundleFile } from '../../logic/zipBundle'
import { useRuleMappings } from '../../state/mappingsContext'
import { useSelectionStore } from '../../state/selectionStore'
import { useVocabularyIndex } from '../../state/vocabularyContext'
import type { ManifestSource } from '../../types/library'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure-chevron'
import { ruleNotes } from '../../logic/generate/ruleNotes'
import { ChecksStatusLine } from './ChecksStatusLine'
import { LinkedFrameworkPanel } from './LinkedFrameworkPanel'
import { ReviewSidePanel } from './ReviewSidePanel'
import { ScopeGroupPanel, type ReviewRuleView } from './ScopeGroupPanel'
import { WizardFooter } from './WizardFooter'

const NO_RELEASE_CHECKS: ReleaseChecksResult = { customChanges: [], newestReleaseChanges: [], historyUnavailableSourceLabels: [] }

export interface ReviewStepProps {
  progress: ReactNode
  scope: ScopeResult
  outputs: readonly GenerateOutput[]
  platform: GeneratePlatformId
  mode: WizardChoices['mode']
  benchmarks: readonly string[]
  followRelated: boolean
  disabledLinkedGroups: readonly string[]
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  benchmarkLabels: ReadonlyMap<string, string>
  sources: ManifestSource[]
  coveredVersions: string[]
  hasValueStep: boolean
  onSetStep: (step: WizardStep) => void
  onSetRuleOverride: (ruleId: string, override: RuleOverride | null) => void
  onSetLinkedGroupEnabled: (groupKey: string, enabled: boolean) => void
}

function saveZip(files: BundleFile[]): void {
  const zipBytes = buildZip(files)
  const url = URL.createObjectURL(new Blob([zipBytes as BlobPart], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `intune-toolkit-bundle-${new Date().toISOString().slice(0, 10)}.zip`
  link.click()
  // Revoking synchronously can cancel the download in some browsers before
  // it has read the blob.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function SectionHeading({ children }: { children: string }) {
  return <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{children}</h3>
}

function NotGeneratedPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-panel">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">{title}</span>
          <span className="block text-xs text-muted-foreground">{description}</span>
        </span>
        <DisclosureChevron isOpen={isOpen} />
      </button>
      {isOpen && <div className="border-t border-border px-4 pb-4">{children}</div>}
    </section>
  )
}

const NOTHING_TO_DOWNLOAD_REASON = 'Nothing to download: every rule is unticked or still needs a value.'

export function ReviewStep(props: ReviewStepProps) {
  const { scope, outputs, platform, mode, benchmarks, ruleOverrides, benchmarkLabels, sources, coveredVersions, hasValueStep } = props
  const { rowsById } = useRuleMappings()
  const vocabularyIndex = useVocabularyIndex()
  const selections = useSelectionStore((store) => store.selections)
  const platformLabel = platformById(platform).label

  const scopedRules = useMemo(() => [...scope.primary, ...scope.linked], [scope])
  // Every listed rule is loaded, switched on or not, so ticking one never fetches again.
  const refs = useMemo(
    () => [...scopedRules.map((scopedRule) => scopedRule.ruleId), ...scope.anchorIds].flatMap((ruleId) => rowsById.get(ruleId)?.ref ?? []),
    [scopedRules, scope.anchorIds, rowsById],
  )
  const fetched = useFetchedRules(refs, true)
  const fetchedRules = useMemo(() => (fetched.status === 'ready' ? [...fetched.rulesById.values()] : null), [fetched])
  const context = useMemo(() => ({ coveredVersions, vocabularyIndex, sources }), [coveredVersions, vocabularyIndex, sources])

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

  const checkedRuleIds = new Set([...scopedRules.filter((scopedRule) => scopedRule.included).map((scopedRule) => scopedRule.ruleId), ...scope.anchorIds])
  const skippedCustomChanges = (fetchedRules ?? [])
    .filter(({ rule, overlaid }) => checkedRuleIds.has(rule.id) && overlaid.skipped.length > 0)
    .map(({ rule, overlaid }) => ({ ruleId: rule.id, title: rule.title, skipped: overlaid.skipped }))
  // Rules missing an organisation value are a warning, never a block: the rest still downloads.
  const checks = buildGenerateChecks({
    needsValue: plan?.needsValue ?? [],
    skippedCustomChanges,
    ...releaseChecksFor(releaseChecks ?? NO_RELEASE_CHECKS, checkedRuleIds),
  })

  const { byRule: notesByRule, general: generalChecks } = ruleNotes(checks)
  const [showsOnlyRulesWithNotes, setShowsOnlyRulesWithNotes] = useState(false)

  const needsValueIds = new Set(plan?.needsValue.map((note) => note.id) ?? [])
  const generatedIds = new Set(plan?.byOutput.flatMap((outputPlan) => outputPlan.generatable.map((rule) => rule.id)) ?? [])
  const rejectedById = new Map<string, DownloadPlanRuleNote>()
  for (const note of plan?.byOutput.flatMap((outputPlan) => outputPlan.cannotGenerate) ?? []) {
    if (!generatedIds.has(note.id)) rejectedById.set(note.id, note)
  }

  const viewOf = (scopedRule: ScopedRule): ReviewRuleView => {
    const rule = fetched.status === 'ready' ? fetched.rulesById.get(scopedRule.ruleId)?.rule : undefined
    const usableValues = rule === undefined ? {} : usableOdvValues(rule, selections[scopedRule.ruleId]?.odvValues ?? {})
    const valueText = Object.values(usableValues).map(String).join(', ')
    return {
      scopedRule,
      title: displayWithOdvs(rule?.title ?? rowsById.get(scopedRule.ruleId)?.title ?? scopedRule.ruleId, usableValues),
      relation: scopedRuleRelation(scopedRule),
      removedByYou: ruleOverrides[scopedRule.ruleId] === 'exclude',
      needsValue: needsValueIds.has(scopedRule.ruleId),
      valueChip: rule !== undefined && rule.odvs.length > 0 && valueText !== '' ? valueText : null,
      notes: notesByRule.get(scopedRule.ruleId) ?? [],
    }
  }
  const viewsIn = (rules: readonly ScopedRule[], groupKey: string) =>
    rules.filter((scopedRule) => scopedRule.groupKey === groupKey && !rejectedById.has(scopedRule.ruleId)).map(viewOf)
  const primaryGroupKeys = [...new Set(scope.primary.map((scopedRule) => scopedRule.groupKey))]
  const benchmarkLabel = (benchmark: string) => benchmarkLabels.get(benchmark) ?? termLabel(vocabularyIndex, 'benchmarks', benchmark)
  const primaryLabel = (groupKey: string) => {
    if (groupKey === SELECTED_RULES_GROUP) return 'Your selected rules'
    const { framework, benchmark } = groupKeyParts(groupKey)
    return benchmark === null ? termLabel(vocabularyIndex, 'sources', framework) : benchmarkLabel(benchmark)
  }

  const rowProps = {
    outputs,
    onSetIncluded: (scopedRule: ScopedRule, included: boolean) =>
      props.onSetRuleOverride(scopedRule.ruleId, overrideForInclusion(scopedRule, included, props.disabledLinkedGroups)),
    onChangeValues: hasValueStep ? () => props.onSetStep('values') : undefined,
    showsOnlyRulesWithNotes,
  }

  const countsTowardsTotal = (scopedRule: ScopedRule) => scopedRule.included && (plan === null || generatedIds.has(scopedRule.ruleId))
  const countedRules = scopedRules.filter(countsTowardsTotal)
  const totals = {
    total: plan?.ruleCount ?? scope.counts.total,
    fromYourFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'primary').length,
    fromLinkedFrameworks: countedRules.filter((scopedRule) => scopedRule.placement === 'linked').length,
    removed: scopedRules.filter((scopedRule) => !scopedRule.included).length,
    frameworkCount: new Set(countedRules.map((scopedRule) => scopedRule.groupKey)).size,
  }
  const hasNothingToDownload = plan !== null && plan.ruleCount === 0
  const downloadAction = {
    disabled: plan === null || hasNothingToDownload,
    onClick: () => {
      if (plan !== null) saveZip(downloadFiles(plan, context))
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

  const cannotGenerate = [
    ...scope.cannotGenerate.map(({ ruleId, reason }) => ({ id: ruleId, title: rowsById.get(ruleId)?.title ?? ruleId, reason })),
    ...rejectedById.values(),
  ]
  const automatableCount = plan?.manual.length ?? scope.automatableControlIds.length
  const coveringLabels = mode === 'selected' ? ['My selected rules'] : benchmarks.map(benchmarkLabel)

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
              {coveringLabels.map((label) => (
                <span key={label} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {label}
                </span>
              ))}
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
                    rules={viewsIn(scope.primary, groupKey)}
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

              {automatableCount > 0 && (
                <div className="space-y-3">
                  <SectionHeading>Automatable controls</SectionHeading>
                  <NotGeneratedPanel
                    title={pluralize(automatableCount, 'automatable control', 'automatable controls')}
                    description="Controls your organisation attests by hand, partly covered by the rules above. Listed in manual-attestation.md."
                  >
                    {plan === null ? (
                      <p className="pt-3 text-sm text-muted-foreground">Loading rules...</p>
                    ) : (
                      <ul className="space-y-2 pt-3 text-sm">
                        {plan.manual.map((entry) => (
                          <li key={entry.id} className="break-words">
                            <span className="font-mono text-xs break-all">{upstreamRuleId(entry.id)}</span> - {entry.title}
                            <span className="block text-xs text-muted-foreground">
                              Covered by {entry.automatedSupportRuleIds.map(upstreamRuleId).join(', ')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </NotGeneratedPanel>
                </div>
              )}

              {cannotGenerate.length > 0 && (
                <div className="space-y-3">
                  <SectionHeading>Not generated</SectionHeading>
                  <NotGeneratedPanel
                    title={`${pluralize(cannotGenerate.length, 'rule', 'rules')} can't be generated`}
                    description="Left out of the download, each with the reason."
                  >
                    <ul className="space-y-2 pt-3 text-sm">
                      {cannotGenerate.map((note) => (
                        <li key={note.id} className="break-words">
                          <span className="font-mono text-xs break-all">{upstreamRuleId(note.id)}</span> - {note.title}
                          <span className="block text-xs text-muted-foreground">{note.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </NotGeneratedPanel>
                </div>
              )}
            </div>

            <div className="lg:sticky lg:top-0 lg:self-start">
              <ReviewSidePanel
                totals={totals}
                loading={plan === null}
                yourFrameworksLabel={mode === 'selected' ? 'Your selected rules' : coveringLabels.length === 1 ? coveringLabels[0] : 'Your frameworks'}
                outputCounts={outputs.map((output) => ({
                  output,
                  count: plan?.byOutput.find((outputPlan) => outputPlan.output === output)?.generatable.length ?? 0,
                }))}
                showsMacosComplianceGuide={
                  platform === 'macos' && (plan?.byOutput.find((outputPlan) => outputPlan.output === 'compliance')?.generatable.length ?? 0) > 0
                }
                checksLine={
                  <ChecksStatusLine
                    pending={releaseChecks === null}
                    rulesNeedingValueCount={needsValueIds.size}
                    rulesWithNotesCount={notesByRule.size}
                    generalChecks={generalChecks}
                    showsOnlyRulesWithNotes={showsOnlyRulesWithNotes}
                    onSetShowsOnlyRulesWithNotes={setShowsOnlyRulesWithNotes}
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
        hint={<span className="lg:hidden">{hasNothingToDownload ? NOTHING_TO_DOWNLOAD_REASON : `${pluralize(totals.total, 'rule', 'rules')} ready`}</span>}
        primary={{ label: 'Download (.zip)', ...downloadAction, className: 'lg:hidden' }}
      />
    </>
  )
}
