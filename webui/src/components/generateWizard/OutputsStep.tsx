import { Check, ShieldCheck, SlidersHorizontal, Wrench, type LucideIcon } from 'lucide-react'
import { GENERATE_OUTPUT_LABELS, GENERATE_OUTPUTS, type GenerateOutput } from '../../logic/generate/platforms'
import { platformGroups } from '../../logic/platformGroups'
import { isOutputSupported, isOutputSupportedOn } from '../../logic/generate/registry'
import { cn } from '@/lib/utils'

interface OutputCopy {
  icon: LucideIcon
  description: string
  importsInto: string
}

const OUTPUT_COPY: Record<GenerateOutput, OutputCopy> = {
  compliance: {
    icon: ShieldCheck,
    description: 'Check whether devices meet each rule and mark them compliant or not.',
    importsInto: 'Devices > Compliance (custom compliance)',
  },
  configuration: {
    icon: SlidersHorizontal,
    description: 'Push the right settings so devices are configured correctly.',
    importsInto: 'Devices > Configuration',
  },
  remediation: {
    icon: Wrench,
    description: 'Detect a problem and fix it automatically.',
    importsInto: 'Devices > Scripts and remediations',
  },
}

const PILL_BASE = 'rounded-sm px-2 py-0.5 text-xs font-medium'

export function OutputsStep({ chosen, onToggle }: { chosen: readonly GenerateOutput[]; onToggle: (output: GenerateOutput) => void }) {
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-foreground">What do you want to create?</h2>
        <p className="text-sm text-muted-foreground">Pick one or more. Each one becomes a set of files you can import straight into Intune.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {GENERATE_OUTPUTS.map((output) => {
          const { icon: Icon, description, importsInto } = OUTPUT_COPY[output]
          const isSupported = isOutputSupported(output)
          const isChosen = chosen.includes(output)
          return (
            <button
              key={output}
              type="button"
              aria-pressed={isChosen}
              aria-disabled={isSupported ? undefined : true}
              onClick={() => {
                if (isSupported) onToggle(output)
              }}
              className={cn(
                'relative flex flex-col gap-3 rounded-lg border bg-panel p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                isSupported ? 'cursor-pointer' : 'cursor-not-allowed opacity-60',
                isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary hover:bg-primary/15' : 'border-border',
                isSupported && !isChosen && 'hover:bg-muted',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-3 right-3 flex size-5 items-center justify-center rounded-sm border',
                  isChosen ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background',
                )}
              >
                {isChosen && <Check className="size-3.5" />}
              </span>
              <Icon className="size-8 text-primary" aria-hidden="true" />
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-foreground">{GENERATE_OUTPUT_LABELS[output]}</span>
                {!isSupported && <span className={cn(PILL_BASE, 'bg-muted text-muted-foreground')}>Unsupported</span>}
              </span>
              <span className="text-sm text-muted-foreground">{description}</span>
              <span className="text-xs text-muted-foreground">
                Imports into <span className="font-semibold text-foreground">{importsInto}</span>
              </span>
              <span className="mt-auto flex flex-wrap gap-2">
                {platformGroups().map((platform) =>
                  isOutputSupportedOn(output, platform.id) ? (
                    <span key={platform.id} className={cn(PILL_BASE, 'bg-success text-success-foreground')}>
                      {platform.label}
                    </span>
                  ) : (
                    <span key={platform.id} className={cn(PILL_BASE, 'bg-muted text-muted-foreground')}>
                      {platform.label}: Unsupported
                    </span>
                  ),
                )}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
