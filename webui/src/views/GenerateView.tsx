import { useEffect, useMemo } from 'react'
import { ArrowLeft } from 'lucide-react'
import { CoverStep } from '../components/generateWizard/CoverStep'
import { OutputsStep } from '../components/generateWizard/OutputsStep'
import { WizardFooter } from '../components/generateWizard/WizardFooter'
import { WizardProgress, type WizardProgressStep } from '../components/generateWizard/WizardProgress'
import { frameworkCards } from '../logic/generate/frameworkCatalog'
import { GENERATE_OUTPUT_LABELS, platformById } from '../logic/generate/platforms'
import { frameworkRuleCount, resolveScope } from '../logic/generate/scope'
import { useGenerateWizardStore } from '../state/generateWizardStore'
import { useRuleMappings } from '../state/mappingsContext'
import { useVocabularyIndex } from '../state/vocabularyContext'
import { Button } from '@/components/ui/button'
import type { ViewContext } from './viewContext'

// Wired in the values-step task; until then the step is never offered.
const hasValueStep = false

const NO_RULES: ReadonlySet<string> = new Set()

export function GenerateView({ enabledSelections }: Pick<ViewContext, 'enabledSelections'>) {
  const choices = {
    step: useGenerateWizardStore((state) => state.step),
    outputs: useGenerateWizardStore((state) => state.outputs),
    platform: useGenerateWizardStore((state) => state.platform),
    mode: useGenerateWizardStore((state) => state.mode),
    benchmarks: useGenerateWizardStore((state) => state.benchmarks),
    followRelated: useGenerateWizardStore((state) => state.followRelated),
    disabledLinkedGroups: useGenerateWizardStore((state) => state.disabledLinkedGroups),
    ruleOverrides: useGenerateWizardStore((state) => state.ruleOverrides),
  }
  const { step, outputs, platform, mode, benchmarks, followRelated, disabledLinkedGroups, ruleOverrides } = choices
  const toggleOutput = useGenerateWizardStore((state) => state.toggleOutput)
  const choosePlatform = useGenerateWizardStore((state) => state.choosePlatform)
  const chooseMode = useGenerateWizardStore((state) => state.chooseMode)
  const toggleBenchmark = useGenerateWizardStore((state) => state.toggleBenchmark)
  const setFollowRelated = useGenerateWizardStore((state) => state.setFollowRelated)
  const setStep = useGenerateWizardStore((state) => state.setStep)
  const normalize = useGenerateWizardStore((state) => state.normalize)

  const { byRule, rowsById } = useRuleMappings()
  const vocabularyIndex = useVocabularyIndex()
  const selectedRuleIds = useMemo(() => new Set(enabledSelections.map((selection) => selection.ref.id)), [enabledSelections])

  const cards = useMemo(
    () => (platform === null ? [] : frameworkCards([...rowsById.values()], platformById(platform), vocabularyIndex)),
    [platform, rowsById, vocabularyIndex],
  )

  // Counted without the user's switches so a card's number is what that
  // framework alone brings, and does not move when other cards are chosen.
  const ruleCountByBenchmark = useMemo(() => {
    const counts = new Map<string, number>()
    if (platform === null) return counts
    const countInput = { outputs, platform, selectedRuleIds: NO_RULES, followRelated, disabledLinkedGroups: [], ruleOverrides: {}, rowsById, byRule }
    for (const card of cards) counts.set(card.benchmark, frameworkRuleCount(countInput, card.benchmark))
    return counts
  }, [cards, platform, outputs, followRelated, rowsById, byRule])

  const scope = useMemo(
    () =>
      platform === null
        ? null
        : resolveScope({ outputs, platform, mode, benchmarks, selectedRuleIds, followRelated, disabledLinkedGroups, ruleOverrides, rowsById, byRule }),
    [platform, outputs, mode, benchmarks, selectedRuleIds, followRelated, disabledLinkedGroups, ruleOverrides, rowsById, byRule],
  )

  // Until the library has loaded there are no rows, and pruning against an
  // empty library would wipe choices restored from the previous visit.
  useEffect(() => {
    if (rowsById.size === 0) return
    normalize({
      offeredBenchmarks: new Set(cards.map((card) => card.benchmark)),
      scopeRuleIds: new Set(
        scope === null ? [] : [...scope.primary, ...scope.linked].map((scopedRule) => scopedRule.ruleId).concat(scope.cannotGenerate.map((rule) => rule.ruleId)),
      ),
      linkedGroupKeys: new Set(scope === null ? [] : scope.linkedGroups.map((group) => group.groupKey)),
      selectedCount: selectedRuleIds.size,
    })
  }, [rowsById, cards, scope, selectedRuleIds, normalize])

  const steps: WizardProgressStep[] = [
    { id: 'outputs', label: 'What to create' },
    { id: 'cover', label: 'What to cover' },
    ...(hasValueStep ? [{ id: 'values' as const, label: 'Organisation values' }] : []),
    { id: 'review', label: 'Review & download' },
  ]
  const totalRules = scope?.counts.total ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <main className="flex-1 space-y-6 overflow-y-auto px-4 py-6">
        <WizardProgress steps={steps} current={step} />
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
            onToggleBenchmark={toggleBenchmark}
            onSetFollowRelated={setFollowRelated}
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
            label: hasValueStep ? 'Continue' : `Review ${totalRules} rules`,
            disabled: totalRules === 0,
            onClick: () => setStep(hasValueStep ? 'values' : 'review'),
          }}
        />
      )}
    </div>
  )
}
