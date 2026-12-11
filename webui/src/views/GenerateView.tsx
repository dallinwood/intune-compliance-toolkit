import { useCallback, useEffect, useMemo } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useFetchedRules } from '../hooks/useFetchedRules'
import { CoverStep } from '../components/generateWizard/CoverStep'
import { LoadingIndicator } from '../components/generateWizard/LoadingIndicator'
import { OutputsStep } from '../components/generateWizard/OutputsStep'
import { ReviewStep } from '../components/generateWizard/ReviewStep'
import { ValuesStep } from '../components/generateWizard/ValuesStep'
import { WizardFooter } from '../components/generateWizard/WizardFooter'
import { WizardProgress, type WizardProgressStep } from '../components/generateWizard/WizardProgress'
import { frameworkOptions } from '../logic/generate/frameworkCatalog'
import { GENERATE_OUTPUT_LABELS } from '../logic/generate/platforms'
import { firstChosenGroupOfRow, rulePlatformKey } from '../logic/platformGroups'
import { benchmarkRuleCount, coverageBreakdown, frameworkRuleCount, resolveScope, type RuleOverride, type ScopedRule, type ScopeResult } from '../logic/generate/scope'
import { neededEntries, valueRuleEntries } from '../logic/generate/valueStep'
import { overridesOnPlatform, ruleIdsOnPlatform, stepStates, type WizardStep } from '../logic/generate/wizardState'
import { useGenerateWizardStore } from '../state/generateWizardStore'
import { useRuleMappings } from '../state/mappingsContext'
import { useSelectionStore } from '../state/selectionStore'
import { useChosenPlatformGroups } from '../state/useChosenPlatformGroups'
import { useVocabularyIndex } from '../state/vocabularyContext'
import { Button } from '@/components/ui/button'
import type { ViewContext } from './viewContext'

const NO_RULES: ReadonlySet<string> = new Set()
const NO_SCOPED_RULES: ScopedRule[] = []

// Review still covers one platform until it lists every chosen platform (plan Tasks 3 and 5): the rules that
// platform can build, each with its outputs and inclusion there.
function scopeOnPlatform(scope: ScopeResult, platformId: string): ScopeResult {
  const rulesOnPlatform = (scopedRules: readonly ScopedRule[]): ScopedRule[] =>
    scopedRules.flatMap((scopedRule) => {
      const platformEntry = scopedRule.platforms.find((candidate) => candidate.platformId === platformId)
      return platformEntry === undefined ? [] : [{ ...scopedRule, outputs: platformEntry.outputs, included: platformEntry.included }]
    })
  return {
    ...scope,
    primary: rulesOnPlatform(scope.primary),
    linked: rulesOnPlatform(scope.linked),
    cannotGenerate: scope.cannotGenerate.filter((unsupported) => unsupported.platformIds.includes(platformId)),
  }
}

export function GenerateView({ enabledSelections, sources, coveredVersions }: Pick<ViewContext, 'enabledSelections' | 'sources' | 'coveredVersions'>) {
  const choices = {
    step: useGenerateWizardStore((state) => state.step),
    outputs: useGenerateWizardStore((state) => state.outputs),
    platforms: useGenerateWizardStore((state) => state.platforms),
    mode: useGenerateWizardStore((state) => state.mode),
    frameworks: useGenerateWizardStore((state) => state.frameworks),
    benchmarks: useGenerateWizardStore((state) => state.benchmarks),
    followRelated: useGenerateWizardStore((state) => state.followRelated),
    disabledLinkedGroups: useGenerateWizardStore((state) => state.disabledLinkedGroups),
    ruleOverrides: useGenerateWizardStore((state) => state.ruleOverrides),
    includeAllVersionsRuleIds: useGenerateWizardStore((state) => state.includeAllVersionsRuleIds),
    includeUserSettingRuleIds: useGenerateWizardStore((state) => state.includeUserSettingRuleIds),
    valuesFilter: useGenerateWizardStore((state) => state.valuesFilter),
    remediationPackaging: useGenerateWizardStore((state) => state.remediationPackaging),
  }
  const { step, outputs, platforms, mode, frameworks, benchmarks, followRelated, disabledLinkedGroups, valuesFilter, remediationPackaging } = choices
  // A restored platform the platforms file no longer lists counts as unchosen until normalize clears it.
  const chosenGroups = useChosenPlatformGroups()
  const chosenPlatformIds = useMemo(() => chosenGroups.map((group) => group.id), [chosenGroups])
  // Review still works on one platform, the first chosen, until it lists every chosen platform.
  const platform = chosenPlatformIds[0] ?? null
  const storedRuleOverrides = choices.ruleOverrides
  const reviewRuleOverrides = useMemo(() => (platform === null ? {} : overridesOnPlatform(storedRuleOverrides, platform)), [storedRuleOverrides, platform])
  const includeAllVersionsRuleIds = useMemo(
    () => (platform === null ? [] : ruleIdsOnPlatform(choices.includeAllVersionsRuleIds, platform)),
    [choices.includeAllVersionsRuleIds, platform],
  )
  const includeUserSettingRuleIds = useMemo(
    () => (platform === null ? [] : ruleIdsOnPlatform(choices.includeUserSettingRuleIds, platform)),
    [choices.includeUserSettingRuleIds, platform],
  )
  const setValuesFilter = useGenerateWizardStore((state) => state.setValuesFilter)
  const setRuleOverrideByKey = useGenerateWizardStore((state) => state.setRuleOverride)
  const setIncludeAllVersionsByKey = useGenerateWizardStore((state) => state.setIncludeAllVersions)
  const setIncludeUserSettingsByKey = useGenerateWizardStore((state) => state.setIncludeUserSettings)
  const setReviewRuleOverride = (ruleId: string, override: RuleOverride | null) => {
    if (platform !== null) setRuleOverrideByKey(rulePlatformKey(ruleId, platform), override)
  }
  const setIncludeAllVersions = useCallback(
    (ruleId: string, include: boolean) => {
      if (platform !== null) setIncludeAllVersionsByKey(rulePlatformKey(ruleId, platform), include)
    },
    [platform, setIncludeAllVersionsByKey],
  )
  const setIncludeUserSettings = (ruleId: string, include: boolean) => {
    if (platform !== null) setIncludeUserSettingsByKey(rulePlatformKey(ruleId, platform), include)
  }
  const selections = useSelectionStore((state) => state.selections)
  const setOdvValue = useSelectionStore((state) => state.setOdvValue)
  const toggleOutput = useGenerateWizardStore((state) => state.toggleOutput)
  const setRemediationPackaging = useGenerateWizardStore((state) => state.setRemediationPackaging)
  const togglePlatform = useGenerateWizardStore((state) => state.togglePlatform)
  const chooseMode = useGenerateWizardStore((state) => state.chooseMode)
  const toggleFramework = useGenerateWizardStore((state) => state.toggleFramework)
  const toggleBenchmark = useGenerateWizardStore((state) => state.toggleBenchmark)
  const setFollowRelated = useGenerateWizardStore((state) => state.setFollowRelated)
  const setLinkedGroupEnabled = useGenerateWizardStore((state) => state.setLinkedGroupEnabled)
  const setStep = useGenerateWizardStore((state) => state.setStep)
  const normalize = useGenerateWizardStore((state) => state.normalize)

  const { byRule, rowsById } = useRuleMappings()
  const vocabularyIndex = useVocabularyIndex()
  const selectedRuleIds = useMemo(() => new Set(enabledSelections.map((selection) => selection.ref.id)), [enabledSelections])

  const options = useMemo(
    () => (chosenGroups.length === 0 ? [] : frameworkOptions([...rowsById.values()], sources, chosenGroups, vocabularyIndex)),
    [chosenGroups, rowsById, sources, vocabularyIndex],
  )
  const carryingSourcesByBenchmark = useMemo(() => {
    const carryingSources = new Map<string, string[]>()
    for (const option of options) {
      for (const benchmark of option.benchmarks) carryingSources.set(benchmark.code, [...(carryingSources.get(benchmark.code) ?? []), option.sourceName])
    }
    return carryingSources
  }, [options])

  // Counted without the user's choices so a number is what that framework or benchmark alone brings,
  // and does not move when other cards are chosen.
  const { ruleCountByFramework, ruleCountByBenchmark } = useMemo(() => {
    const frameworkCounts = new Map<string, number>()
    const benchmarkCounts = new Map<string, Map<string, number>>()
    if (chosenPlatformIds.length === 0) return { ruleCountByFramework: frameworkCounts, ruleCountByBenchmark: benchmarkCounts }
    const countInput = { outputs, platforms: chosenPlatformIds, selectedRuleIds: NO_RULES, followRelated, disabledLinkedGroups: [], ruleOverrides: {}, rowsById, byRule }
    for (const option of options) {
      frameworkCounts.set(option.sourceName, frameworkRuleCount(countInput, option.sourceName))
      benchmarkCounts.set(
        option.sourceName,
        new Map(option.benchmarks.map((benchmark) => [benchmark.code, benchmarkRuleCount(countInput, option.sourceName, benchmark.code)])),
      )
    }
    return { ruleCountByFramework: frameworkCounts, ruleCountByBenchmark: benchmarkCounts }
  }, [options, chosenPlatformIds, outputs, followRelated, rowsById, byRule])

  const handleToggleFramework = (sourceName: string) => {
    const option = options.find((candidate) => candidate.sourceName === sourceName)
    const otherChosenOptions = options.filter((candidate) => candidate.sourceName !== sourceName && frameworks.includes(candidate.sourceName))
    const benchmarksOnlyHere = (option?.benchmarks ?? [])
      .map((benchmark) => benchmark.code)
      .filter((code) => !otherChosenOptions.some((other) => other.benchmarks.some((benchmark) => benchmark.code === code)))
    toggleFramework(sourceName, benchmarksOnlyHere)
  }

  const scope = useMemo(
    () =>
      chosenPlatformIds.length === 0
        ? null
        : resolveScope({
            outputs,
            platforms: chosenPlatformIds,
            mode,
            frameworks,
            benchmarks,
            selectedRuleIds,
            followRelated,
            disabledLinkedGroups,
            ruleOverrides: storedRuleOverrides,
            rowsById,
            byRule,
          }),
    [chosenPlatformIds, outputs, mode, frameworks, benchmarks, selectedRuleIds, followRelated, disabledLinkedGroups, storedRuleOverrides, rowsById, byRule],
  )

  // Until the library has loaded there are no rows, and pruning against an
  // empty library would wipe choices restored from the previous visit.
  useEffect(() => {
    if (rowsById.size === 0) return
    normalize({
      offeredFrameworks: new Set(options.map((option) => option.sourceName)),
      frameworksByBenchmark: carryingSourcesByBenchmark,
      offeredBenchmarks: new Set(carryingSourcesByBenchmark.keys()),
      scopeRuleKeys: new Set(
        scope === null
          ? []
          : [...scope.primary, ...scope.linked]
              .flatMap((scopedRule) => scopedRule.platforms.map((platformEntry) => rulePlatformKey(scopedRule.ruleId, platformEntry.platformId)))
              .concat(scope.cannotGenerate.flatMap((unsupported) => unsupported.platformIds.map((platformId) => rulePlatformKey(unsupported.ruleId, platformId)))),
      ),
      linkedGroupKeys: new Set(scope === null ? [] : scope.linkedGroups.map((group) => group.groupKey)),
      selectedCount: selectedRuleIds.size,
    })
  }, [rowsById, options, carryingSourcesByBenchmark, scope, selectedRuleIds, normalize])

  const scopedValueRules = useMemo(
    () =>
      scope === null
        ? NO_SCOPED_RULES
        : [...scope.primary, ...scope.linked].filter(
            // A rule the user left out stays listed, so leaving one out keeps its card (with undo) and the step itself.
            (scopedRule) =>
              (scopedRule.included ||
                scopedRule.platforms.some((platformEntry) => storedRuleOverrides[rulePlatformKey(scopedRule.ruleId, platformEntry.platformId)] === 'exclude')) &&
              rowsById.get(scopedRule.ruleId)?.hasOdv === true,
          ),
    [scope, rowsById, storedRuleOverrides],
  )
  const hasValueStep = scopedValueRules.length > 0
  // A restored visit can be on a values or review step that this run no longer has.
  useEffect(() => {
    if (step === 'values' && scope !== null && !hasValueStep) setStep('cover')
    if (step === 'review' && scope === null && rowsById.size > 0) setStep('cover')
  }, [step, scope, hasValueStep, rowsById, setStep])
  const valueRuleRefs = useMemo(
    () => scopedValueRules.flatMap((scopedRule) => rowsById.get(scopedRule.ruleId)?.ref ?? []),
    [scopedValueRules, rowsById],
  )
  // Also loaded on review (from the same rule cache) so the progress badge counts what the review flags.
  const fetchedValueRules = useFetchedRules(valueRuleRefs, hasValueStep && (step === 'values' || step === 'review'))
  const fetchedRulesInScope = useMemo(
    () =>
      fetchedValueRules.status === 'ready'
        ? scopedValueRules.flatMap((scopedRule) => fetchedValueRules.rulesById.get(scopedRule.ruleId) ?? [])
        : null,
    [fetchedValueRules, scopedValueRules],
  )
  const valueEntries = useMemo(() => {
    if (fetchedRulesInScope === null) return []
    const platformOfRule = (ruleId: string) => {
      const row = rowsById.get(ruleId)
      return row === undefined ? undefined : firstChosenGroupOfRow(row, chosenGroups)
    }
    return valueRuleEntries(fetchedRulesInScope.map((fetched) => fetched.rule), selections, platformOfRule)
  }, [fetchedRulesInScope, selections, rowsById, chosenGroups])
  const valueLoadProgress = fetchedValueRules.status === 'loading' ? fetchedValueRules : null
  const scopedByRuleId = useMemo(() => new Map(scopedValueRules.map((scopedRule) => [scopedRule.ruleId, scopedRule])), [scopedValueRules])
  // The values step leaves a rule out, or puts it back, on every platform it is built on, so it reads
  // per rule: listed but included nowhere means the user left it out.
  const valueStepRuleOverrides = useMemo(
    () => Object.fromEntries(scopedValueRules.filter((scopedRule) => !scopedRule.included).map((scopedRule) => [scopedRule.ruleId, 'exclude' as const])),
    [scopedValueRules],
  )
  const setValueStepRuleOverride = (ruleId: string, override: RuleOverride | null) => {
    for (const platformEntry of scopedByRuleId.get(ruleId)?.platforms ?? []) setRuleOverrideByKey(rulePlatformKey(ruleId, platformEntry.platformId), override)
  }
  const neededValueCount = neededEntries(valueEntries, valueStepRuleOverrides).length
  const benchmarkLabels = useMemo(
    () => new Map(options.flatMap((option) => option.benchmarks.map((benchmark) => [benchmark.code, benchmark.label] as const))),
    [options],
  )

  const stepOrder: WizardStep[] = ['outputs', 'cover', ...(hasValueStep ? ['values' as const] : []), 'review']
  const stepStateById = stepStates(stepOrder, step, { outputsChosen: outputs.length > 0, coverageHasRules: (scope?.counts.total ?? 0) > 0 })
  const stepLabels: Record<WizardStep, string> = { outputs: 'What to create', cover: 'What to cover', values: 'Set values', review: 'Review & download' }
  const steps: WizardProgressStep[] = stepOrder.map((stepId) => ({
    id: stepId,
    label: stepLabels[stepId],
    state: stepStateById[stepId],
    ...(stepId === 'values' && neededValueCount > 0 ? { badge: `${neededValueCount} needed` } : {}),
  }))
  const totalRules = scope?.counts.total ?? 0
  const breakdown = useMemo(() => (scope === null ? null : coverageBreakdown(scope)), [scope])
  const reviewScope = useMemo(() => (scope === null || platform === null ? null : scopeOnPlatform(scope, platform)), [scope, platform])
  const progress = <WizardProgress steps={steps} onSelectStep={setStep} />

  if (step === 'review' && reviewScope !== null && platform !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ReviewStep
          progress={progress}
          scope={reviewScope}
          outputs={outputs}
          platform={platform}
          mode={mode}
          frameworks={frameworks}
          benchmarks={benchmarks}
          selectedCount={selectedRuleIds.size}
          frameworkOptions={options}
          ruleCountByBenchmark={ruleCountByBenchmark}
          followRelated={followRelated}
          disabledLinkedGroups={disabledLinkedGroups}
          ruleOverrides={reviewRuleOverrides}
          includeAllVersionsRuleIds={includeAllVersionsRuleIds}
          includeUserSettingRuleIds={includeUserSettingRuleIds}
          remediationPackaging={remediationPackaging}
          benchmarkLabels={benchmarkLabels}
          sources={sources}
          coveredVersions={coveredVersions[platform] ?? []}
          hasValueStep={hasValueStep}
          onSetStep={setStep}
          onSetRuleOverride={setReviewRuleOverride}
          onSetIncludeAllVersions={setIncludeAllVersions}
          onSetIncludeUserSettings={setIncludeUserSettings}
          onSetLinkedGroupEnabled={setLinkedGroupEnabled}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <main className="relative flex-1 space-y-6 overflow-y-auto px-4 py-6">
        {progress}
        {step === 'outputs' && <OutputsStep chosen={outputs} onToggle={toggleOutput} remediationPackaging={remediationPackaging} onChooseRemediationPackaging={setRemediationPackaging} />}
        {step === 'cover' && (
          <CoverStep
            outputs={outputs}
            platform={platform}
            platforms={platforms}
            mode={mode}
            frameworks={frameworks}
            benchmarks={benchmarks}
            followRelated={followRelated}
            selectedCount={selectedRuleIds.size}
            options={options}
            ruleCountByFramework={ruleCountByFramework}
            ruleCountByBenchmark={ruleCountByBenchmark}
            total={totalRules}
            breakdown={breakdown}
            onTogglePlatform={togglePlatform}
            onChooseMode={chooseMode}
            onToggleFramework={handleToggleFramework}
            onToggleBenchmark={toggleBenchmark}
            onSetFollowRelated={setFollowRelated}
          />
        )}
        {step === 'values' && (
          <ValuesStep
            fetchedRules={fetchedRulesInScope}
            loadProgress={valueLoadProgress}
            failedCount={fetchedValueRules.status === 'ready' ? fetchedValueRules.failedRuleIds.size : 0}
            scopedByRuleId={scopedByRuleId}
            entries={valueEntries}
            selections={selections}
            valuesFilter={valuesFilter}
            benchmarkLabels={benchmarkLabels}
            chosenBenchmarks={mode === 'frameworks' ? benchmarks : []}
            ruleOverrides={valueStepRuleOverrides}
            onFilterChange={setValuesFilter}
            onFill={(fillEntries) => fillEntries.forEach((fill) => setOdvValue(fill.ref, fill.name, fill.value))}
            onSetRuleOverride={setValueStepRuleOverride}
          />
        )}
      </main>
      {step === 'outputs' && (
        <WizardFooter
          hint={
            outputs.length === 0
              ? 'Nothing selected yet'
              : `${outputs.length} selected · ${outputs.map((output) => GENERATE_OUTPUT_LABELS[output]).join(', ')}`
          }
          primary={{ label: 'Continue', disabled: outputs.length === 0, onClick: () => setStep('cover') }}
        />
      )}
      {step === 'cover' && (
        <WizardFooter
          left={
            <Button variant="ghost" onClick={() => setStep('outputs')}>
              <ArrowLeft aria-hidden="true" />
              Back
            </Button>
          }
          primary={{
            label: hasValueStep ? 'Continue' : `Review about ${totalRules} rules`,
            disabled: totalRules === 0,
            onClick: () => setStep(hasValueStep ? 'values' : 'review'),
          }}
        />
      )}
      {step === 'values' && (
        <WizardFooter
          left={
            <Button variant="ghost" onClick={() => setStep('cover')}>
              <ArrowLeft aria-hidden="true" />
              Back
            </Button>
          }
          hint={
            fetchedRulesInScope === null ? (
              <LoadingIndicator layout="inline" label="Loading rules…" />
            ) : (
              <b className="font-semibold text-foreground">{`${neededValueCount} still need a value`}</b>
            )
          }
          primary={{ label: 'Continue to review', disabled: false, onClick: () => setStep('review') }}
        />
      )}
    </div>
  )
}
