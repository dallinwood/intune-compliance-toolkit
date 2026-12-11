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
import { platformGroupById, platformGroups, rulePlatformKey } from '../logic/platformGroups'
import { benchmarkRuleCount, coverageBreakdown, frameworkRuleCount, resolveScope, type RuleOverride, type ScopedRule } from '../logic/generate/scope'
import { neededEntries, valueRuleEntries } from '../logic/generate/valueStep'
import { overridesOnPlatform, ruleIdsOnPlatform, stepStates, type WizardStep } from '../logic/generate/wizardState'
import { useGenerateWizardStore } from '../state/generateWizardStore'
import { useRuleMappings } from '../state/mappingsContext'
import { useSelectionStore } from '../state/selectionStore'
import { useVocabularyIndex } from '../state/vocabularyContext'
import { Button } from '@/components/ui/button'
import type { ViewContext } from './viewContext'

const NO_RULES: ReadonlySet<string> = new Set()
const NO_SCOPED_RULES: ScopedRule[] = []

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
  // Scope, values and review still work on one platform: the first chosen one the platforms file lists.
  // A restored platform the platforms file no longer lists counts as unchosen until normalize clears it.
  const platform = platforms.find((platformId) => platformGroups().some((group) => group.id === platformId)) ?? null
  const storedRuleOverrides = choices.ruleOverrides
  const ruleOverrides = useMemo(() => (platform === null ? {} : overridesOnPlatform(storedRuleOverrides, platform)), [storedRuleOverrides, platform])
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
  const setRuleOverride = (ruleId: string, override: RuleOverride | null) => {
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
    () => (platform === null ? [] : frameworkOptions([...rowsById.values()], sources, platformGroupById(platform), vocabularyIndex)),
    [platform, rowsById, sources, vocabularyIndex],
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
    if (platform === null) return { ruleCountByFramework: frameworkCounts, ruleCountByBenchmark: benchmarkCounts }
    const countInput = { outputs, platform, selectedRuleIds: NO_RULES, followRelated, disabledLinkedGroups: [], ruleOverrides: {}, rowsById, byRule }
    for (const option of options) {
      frameworkCounts.set(option.sourceName, frameworkRuleCount(countInput, option.sourceName))
      benchmarkCounts.set(
        option.sourceName,
        new Map(option.benchmarks.map((benchmark) => [benchmark.code, benchmarkRuleCount(countInput, option.sourceName, benchmark.code)])),
      )
    }
    return { ruleCountByFramework: frameworkCounts, ruleCountByBenchmark: benchmarkCounts }
  }, [options, platform, outputs, followRelated, rowsById, byRule])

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
      platform === null
        ? null
        : resolveScope({ outputs, platform, mode, frameworks, benchmarks, selectedRuleIds, followRelated, disabledLinkedGroups, ruleOverrides, rowsById, byRule }),
    [platform, outputs, mode, frameworks, benchmarks, selectedRuleIds, followRelated, disabledLinkedGroups, ruleOverrides, rowsById, byRule],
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
        scope === null || platform === null
          ? []
          : [...scope.primary, ...scope.linked]
              .map((scopedRule) => scopedRule.ruleId)
              .concat(scope.cannotGenerate.map((rule) => rule.ruleId))
              .map((ruleId) => rulePlatformKey(ruleId, platform)),
      ),
      linkedGroupKeys: new Set(scope === null ? [] : scope.linkedGroups.map((group) => group.groupKey)),
      selectedCount: selectedRuleIds.size,
    })
  }, [rowsById, options, carryingSourcesByBenchmark, scope, platform, selectedRuleIds, normalize])

  const scopedValueRules = useMemo(
    () =>
      scope === null
        ? NO_SCOPED_RULES
        : [...scope.primary, ...scope.linked].filter(
            // A rule the user left out stays listed, so leaving one out keeps its card (with undo) and the step itself.
            (scopedRule) => (scopedRule.included || ruleOverrides[scopedRule.ruleId] === 'exclude') && rowsById.get(scopedRule.ruleId)?.hasOdv === true,
          ),
    [scope, rowsById, ruleOverrides],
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
  const valueEntries = useMemo(
    () => (fetchedRulesInScope === null ? [] : valueRuleEntries(fetchedRulesInScope.map((fetched) => fetched.rule), selections, platform === null ? undefined : platformGroupById(platform))),
    [fetchedRulesInScope, selections, platform],
  )
  const valueLoadProgress = fetchedValueRules.status === 'loading' ? fetchedValueRules : null
  const neededValueCount = neededEntries(valueEntries, ruleOverrides).length
  const scopedByRuleId = useMemo(() => new Map(scopedValueRules.map((scopedRule) => [scopedRule.ruleId, scopedRule])), [scopedValueRules])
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
  const progress = <WizardProgress steps={steps} onSelectStep={setStep} />

  if (step === 'review' && scope !== null && platform !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ReviewStep
          progress={progress}
          scope={scope}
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
          ruleOverrides={ruleOverrides}
          includeAllVersionsRuleIds={includeAllVersionsRuleIds}
          includeUserSettingRuleIds={includeUserSettingRuleIds}
          remediationPackaging={remediationPackaging}
          benchmarkLabels={benchmarkLabels}
          sources={sources}
          coveredVersions={coveredVersions[platform] ?? []}
          hasValueStep={hasValueStep}
          onSetStep={setStep}
          onSetRuleOverride={setRuleOverride}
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
            ruleOverrides={ruleOverrides}
            onFilterChange={setValuesFilter}
            onFill={(fillEntries) => fillEntries.forEach((fill) => setOdvValue(fill.ref, fill.name, fill.value))}
            onSetRuleOverride={setRuleOverride}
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
