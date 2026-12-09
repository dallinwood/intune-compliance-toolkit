import { useEffect, useMemo } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useFetchedRules } from '../hooks/useFetchedRules'
import { CoverStep } from '../components/generateWizard/CoverStep'
import { OutputsStep } from '../components/generateWizard/OutputsStep'
import { ReviewStep } from '../components/generateWizard/ReviewStep'
import { ValuesStep } from '../components/generateWizard/ValuesStep'
import { WizardFooter } from '../components/generateWizard/WizardFooter'
import { WizardProgress, type WizardProgressStep } from '../components/generateWizard/WizardProgress'
import { benchmarkCardsOf, frameworkOptions } from '../logic/generate/frameworkCatalog'
import { GENERATE_OUTPUT_LABELS, platformById } from '../logic/generate/platforms'
import { benchmarkRuleCount, resolveScope, type ScopedRule } from '../logic/generate/scope'
import { neededEntries, valueRuleEntries } from '../logic/generate/valueStep'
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
    platform: useGenerateWizardStore((state) => state.platform),
    mode: useGenerateWizardStore((state) => state.mode),
    frameworks: useGenerateWizardStore((state) => state.frameworks),
    benchmarks: useGenerateWizardStore((state) => state.benchmarks),
    followRelated: useGenerateWizardStore((state) => state.followRelated),
    disabledLinkedGroups: useGenerateWizardStore((state) => state.disabledLinkedGroups),
    ruleOverrides: useGenerateWizardStore((state) => state.ruleOverrides),
    valuesFilter: useGenerateWizardStore((state) => state.valuesFilter),
  }
  const { step, outputs, platform, mode, frameworks, benchmarks, followRelated, disabledLinkedGroups, ruleOverrides, valuesFilter } = choices
  const setValuesFilter = useGenerateWizardStore((state) => state.setValuesFilter)
  const setRuleOverride = useGenerateWizardStore((state) => state.setRuleOverride)
  const selections = useSelectionStore((state) => state.selections)
  const setOdvValue = useSelectionStore((state) => state.setOdvValue)
  const toggleOutput = useGenerateWizardStore((state) => state.toggleOutput)
  const choosePlatform = useGenerateWizardStore((state) => state.choosePlatform)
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
    () => (platform === null ? [] : frameworkOptions([...rowsById.values()], sources, platformById(platform), vocabularyIndex)),
    [platform, rowsById, sources, vocabularyIndex],
  )
  const cards = useMemo(() => benchmarkCardsOf(options), [options])
  const carryingSourcesByBenchmark = useMemo(() => {
    const carryingSources = new Map<string, string[]>()
    for (const option of options) {
      for (const benchmark of option.benchmarks) carryingSources.set(benchmark.code, [...(carryingSources.get(benchmark.code) ?? []), option.sourceName])
    }
    return carryingSources
  }, [options])

  // Transitional until the step shows framework cards: a benchmark card stands for every framework carrying it,
  // which is what round 1 seeded.
  const handleToggleBenchmark = (benchmark: string) => {
    const carryingSources = carryingSourcesByBenchmark.get(benchmark) ?? []
    const isChoosing = !benchmarks.includes(benchmark)
    toggleBenchmark(benchmark)
    for (const sourceName of carryingSources) {
      const option = options.find((candidate) => candidate.sourceName === sourceName)
      if (option === undefined) continue
      const optionBenchmarks = option.benchmarks.map((candidate) => candidate.code)
      const stillNarrowed = benchmarks.some((chosen) => chosen !== benchmark && optionBenchmarks.includes(chosen))
      if (isChoosing && !frameworks.includes(sourceName)) toggleFramework(sourceName, optionBenchmarks)
      if (!isChoosing && frameworks.includes(sourceName) && !stillNarrowed) toggleFramework(sourceName, optionBenchmarks)
    }
  }

  // Counted without the user's switches so a card's number is what that
  // framework alone brings, and does not move when other cards are chosen.
  // Summed over the sources carrying the benchmark (each carries its own in today's library) until Task 5.
  const ruleCountByBenchmark = useMemo(() => {
    const counts = new Map<string, number>()
    if (platform === null) return counts
    const countInput = { outputs, platform, selectedRuleIds: NO_RULES, followRelated, disabledLinkedGroups: [], ruleOverrides: {}, rowsById, byRule }
    for (const card of cards) {
      const carryingSources = carryingSourcesByBenchmark.get(card.benchmark) ?? []
      const ruleCount = carryingSources.reduce((sum, source) => sum + benchmarkRuleCount(countInput, source, card.benchmark), 0)
      counts.set(card.benchmark, ruleCount)
    }
    return counts
  }, [cards, carryingSourcesByBenchmark, platform, outputs, followRelated, rowsById, byRule])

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
      offeredBenchmarks: new Set(cards.map((card) => card.benchmark)),
      scopeRuleIds: new Set(
        scope === null ? [] : [...scope.primary, ...scope.linked].map((scopedRule) => scopedRule.ruleId).concat(scope.cannotGenerate.map((rule) => rule.ruleId)),
      ),
      linkedGroupKeys: new Set(scope === null ? [] : scope.linkedGroups.map((group) => group.groupKey)),
      selectedCount: selectedRuleIds.size,
    })
  }, [rowsById, options, cards, carryingSourcesByBenchmark, scope, selectedRuleIds, normalize])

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
    () => (fetchedRulesInScope === null ? [] : valueRuleEntries(fetchedRulesInScope.map((fetched) => fetched.rule), selections)),
    [fetchedRulesInScope, selections],
  )
  const neededValueCount = neededEntries(valueEntries, ruleOverrides).length
  const scopedByRuleId = useMemo(() => new Map(scopedValueRules.map((scopedRule) => [scopedRule.ruleId, scopedRule])), [scopedValueRules])
  const benchmarkLabels = useMemo(() => new Map(cards.map((card) => [card.benchmark, card.label])), [cards])

  const steps: WizardProgressStep[] = [
    { id: 'outputs', label: 'What to create' },
    { id: 'cover', label: 'What to cover' },
    ...(hasValueStep
      ? [{ id: 'values' as const, label: 'Set values', ...(neededValueCount > 0 ? { badge: `${neededValueCount} needed` } : {}) }]
      : []),
    { id: 'review', label: 'Review & download' },
  ]
  const totalRules = scope?.counts.total ?? 0
  const manualCount = scope?.anchorIds.length ?? 0
  const progress = <WizardProgress steps={steps} current={step} />

  if (step === 'review' && scope !== null && platform !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ReviewStep
          progress={progress}
          scope={scope}
          outputs={outputs}
          platform={platform}
          mode={mode}
          benchmarks={benchmarks}
          followRelated={followRelated}
          disabledLinkedGroups={disabledLinkedGroups}
          ruleOverrides={ruleOverrides}
          benchmarkLabels={benchmarkLabels}
          sources={sources}
          coveredVersions={coveredVersions}
          hasValueStep={hasValueStep}
          onSetStep={setStep}
          onSetRuleOverride={setRuleOverride}
          onSetLinkedGroupEnabled={setLinkedGroupEnabled}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <main className="flex-1 space-y-6 overflow-y-auto px-4 py-6">
        {progress}
        {step === 'outputs' && <OutputsStep chosen={outputs} onToggle={toggleOutput} />}
        {step === 'cover' && (
          <CoverStep
            outputs={outputs}
            platform={platform}
            mode={mode}
            benchmarks={benchmarks}
            followRelated={followRelated}
            selectedCount={selectedRuleIds.size}
            cards={cards}
            ruleCountByBenchmark={ruleCountByBenchmark}
            counts={scope?.counts ?? null}
            onChoosePlatform={choosePlatform}
            onChooseMode={chooseMode}
            onToggleBenchmark={handleToggleBenchmark}
            onSetFollowRelated={setFollowRelated}
          />
        )}
        {step === 'values' && (
          <ValuesStep
            fetchedRules={fetchedRulesInScope}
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
            label: hasValueStep ? 'Continue' : totalRules === 0 && manualCount > 0 ? 'Review manual controls' : `Review ${totalRules} rules`,
            // A run of only manual controls still downloads, as the attestation checklist.
            disabled: totalRules === 0 && manualCount === 0,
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
            fetchedRulesInScope === null ? 'Loading rules...' : <b className="font-semibold text-foreground">{`${neededValueCount} still need a value`}</b>
          }
          primary={{ label: 'Continue to review', disabled: false, onClick: () => setStep('review') }}
        />
      )}
    </div>
  )
}
