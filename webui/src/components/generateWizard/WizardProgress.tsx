import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { StepState, WizardStep } from '../../logic/generate/wizardState'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface WizardProgressStep {
  id: WizardStep
  label: string
  state: StepState
  badge?: string
}

interface WizardProgressProps {
  steps: readonly WizardProgressStep[]
  onSelectStep: (step: WizardStep) => void
}

function StepMarker({ step, position }: { step: WizardProgressStep; position: number }) {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
        step.state === 'current' && 'border-primary bg-primary text-primary-foreground',
        step.state === 'done' && 'border-success-foreground bg-success text-success-foreground',
        (step.state === 'available' || step.state === 'locked') && 'border-border',
      )}
    >
      {step.state === 'done' ? <Check className="size-3.5" aria-label="Done" /> : position + 1}
    </span>
  )
}

function StepContent({ step, position }: { step: WizardProgressStep; position: number }) {
  return (
    <>
      <StepMarker step={step} position={position} />
      {step.label}
      {step.state === 'locked' && <span className="sr-only">{' (unavailable)'}</span>}
      {step.badge !== undefined && (
        <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">{step.badge}</span>
      )}
    </>
  )
}

function StepEntry({
  step,
  position,
  onSelectStep,
  className,
}: {
  step: WizardProgressStep
  position: number
  onSelectStep: (step: WizardStep) => void
  className?: string
}) {
  const baseClassName = cn('flex items-center gap-2 text-sm', className)
  if (step.state === 'done' || step.state === 'available') {
    return (
      <button
        type="button"
        onClick={() => onSelectStep(step.id)}
        className={cn(baseClassName, 'rounded-md text-left text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring')}
      >
        <StepContent step={step} position={position} />
      </button>
    )
  }
  return (
    <span
      aria-current={step.state === 'current' ? 'step' : undefined}
      aria-disabled={step.state === 'locked' ? 'true' : undefined}
      className={cn(baseClassName, step.state === 'current' ? 'font-semibold text-foreground' : 'text-muted-foreground opacity-60')}
    >
      <StepContent step={step} position={position} />
    </span>
  )
}

export function WizardProgress({ steps, onSelectStep }: WizardProgressProps) {
  const [compactListOpen, setCompactListOpen] = useState(false)
  const currentPosition = steps.findIndex((step) => step.state === 'current')
  return (
    <nav aria-label="Generate progress">
      {currentPosition >= 0 && (
        <div className="space-y-2 sm:hidden">
          <Popover open={compactListOpen} onOpenChange={setCompactListOpen}>
            <PopoverTrigger className="flex items-center gap-1.5 rounded-md text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              Step {currentPosition + 1} of {steps.length} {'·'} {steps[currentPosition].label}
              <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64">
              <ol className="space-y-3">
                {steps.map((step, position) => (
                  <li key={step.id}>
                    <StepEntry
                      step={step}
                      position={position}
                      onSelectStep={(selectedStep) => {
                        setCompactListOpen(false)
                        onSelectStep(selectedStep)
                      }}
                    />
                  </li>
                ))}
              </ol>
            </PopoverContent>
          </Popover>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full bg-primary" style={{ width: `${((currentPosition + 1) / steps.length) * 100}%` }} />
          </div>
        </div>
      )}
      <ol className="hidden flex-wrap items-center gap-x-6 gap-y-2 sm:flex">
        {steps.map((step, position) => (
          <li key={step.id}>
            <StepEntry step={step} position={position} onSelectStep={onSelectStep} />
          </li>
        ))}
      </ol>
    </nav>
  )
}
