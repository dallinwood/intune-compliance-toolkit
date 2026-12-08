import { Check } from 'lucide-react'
import type { WizardStep } from '../../logic/generate/wizardState'
import { cn } from '@/lib/utils'

export interface WizardProgressStep {
  id: WizardStep
  label: string
  badge?: string
}

export function WizardProgress({ steps, current }: { steps: readonly WizardProgressStep[]; current: WizardStep }) {
  const currentPosition = steps.findIndex((step) => step.id === current)
  return (
    <nav aria-label="Generate progress">
      <ol className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {steps.map((step, position) => {
          const isCurrent = position === currentPosition
          const isDone = position < currentPosition
          return (
            <li
              key={step.id}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn('flex items-center gap-2 text-sm', isCurrent ? 'font-semibold text-foreground' : 'text-muted-foreground')}
            >
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full border text-xs font-semibold',
                  isCurrent && 'border-primary bg-primary text-primary-foreground',
                  isDone && 'border-success-foreground bg-success text-success-foreground',
                  !isCurrent && !isDone && 'border-border',
                )}
              >
                {isDone ? <Check className="size-3.5" aria-label="Done" /> : position + 1}
              </span>
              {step.label}
              {step.badge !== undefined && (
                <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">{step.badge}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
