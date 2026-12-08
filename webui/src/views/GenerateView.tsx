import { OutputsStep } from '../components/generateWizard/OutputsStep'
import { WizardFooter } from '../components/generateWizard/WizardFooter'
import { WizardProgress, type WizardProgressStep } from '../components/generateWizard/WizardProgress'
import { GENERATE_OUTPUT_LABELS } from '../logic/generate/platforms'
import { useGenerateWizardStore } from '../state/generateWizardStore'

// Wired in the values-step task; until then the step is never offered.
const hasValueStep = false

export function GenerateView() {
  const step = useGenerateWizardStore((state) => state.step)
  const outputs = useGenerateWizardStore((state) => state.outputs)
  const toggleOutput = useGenerateWizardStore((state) => state.toggleOutput)
  const setStep = useGenerateWizardStore((state) => state.setStep)

  const steps: WizardProgressStep[] = [
    { id: 'outputs', label: 'What to create' },
    { id: 'cover', label: 'What to cover' },
    ...(hasValueStep ? [{ id: 'values' as const, label: 'Organisation values' }] : []),
    { id: 'review', label: 'Review & download' },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <main className="flex-1 space-y-6 overflow-y-auto px-4 py-6">
        <WizardProgress steps={steps} current={step} />
        {step === 'outputs' && <OutputsStep chosen={outputs} onToggle={toggleOutput} />}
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
    </div>
  )
}
