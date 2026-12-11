import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Check, ShieldCheck, SlidersHorizontal, Wrench, type LucideIcon } from 'lucide-react'
import { GENERATE_OUTPUT_LABELS, GENERATE_OUTPUTS, type GenerateOutput, type GeneratePlatformId } from '../../logic/generate/platforms'
import { platformGroupById, platformGroups } from '../../logic/platformGroups'
import { PACKAGE_LIMIT_WARNING } from '../../logic/generate/windowsRemediation'
import type { RemediationPackaging } from '../../logic/generate/remediationPackages'
import { isOutputSupported, isOutputSupportedOn, unsupportedOutputs } from '../../logic/generate/registry'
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

const PACKAGING_CHOICES: readonly { value: RemediationPackaging; label: string }[] = [
  { value: 'section', label: 'One package per section' },
  { value: 'rule', label: 'One package per rule' },
]

export interface OutputsStepProps {
  chosen: readonly GenerateOutput[]
  platforms: readonly GeneratePlatformId[]
  onToggle: (output: GenerateOutput) => void
  onTogglePlatform: (platformId: GeneratePlatformId) => void
  remediationPackaging: RemediationPackaging
  onChooseRemediationPackaging: (packaging: RemediationPackaging) => void
}

export function OutputsStep({ chosen, platforms, onToggle, onTogglePlatform, remediationPackaging, onChooseRemediationPackaging }: OutputsStepProps) {
  const blockedOutputs = unsupportedOutputs(chosen, platforms)
  const chosenPlatformLabels = platforms.map((platformId) => platformGroupById(platformId).label).join(' or ')
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Which platforms?</h2>
        <p className="text-sm text-muted-foreground">Pick one or more. A rule is included when it can be checked automatically on any chosen platform.</p>
        <div role="group" aria-label="Platform" className="grid gap-3 sm:grid-cols-2">
          {platformGroups().map((candidate) => {
            const isChosen = platforms.includes(candidate.id)
            return (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={isChosen}
                onClick={() => onTogglePlatform(candidate.id)}
                className={cn(
                  'relative flex cursor-pointer items-center rounded-lg border bg-panel p-3 pr-10 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                  isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary hover:bg-primary/15' : 'border-border hover:bg-muted',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-1/2 right-3 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm border',
                    isChosen ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background',
                  )}
                >
                  {isChosen && <Check className="size-3.5" />}
                </span>
                <span className="text-sm font-semibold text-foreground">{candidate.label}</span>
              </button>
            )
          })}
        </div>
      </div>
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
                {platformGroups().map((platform) => {
                  const dimmed = platforms.length > 0 && !platforms.includes(platform.id)
                  return isOutputSupportedOn(output, platform.id) ? (
                    <span key={platform.id} className={cn(PILL_BASE, 'bg-success text-success-foreground', dimmed && 'opacity-40')}>
                      {platform.label}
                    </span>
                  ) : (
                    <span key={platform.id} className={cn(PILL_BASE, 'bg-muted text-muted-foreground', dimmed && 'opacity-40')}>
                      {platform.label}: Unsupported
                    </span>
                  )
                })}
              </span>
            </button>
          )
        })}
      </div>
      {platforms.length > 0 && blockedOutputs.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-destructive">
          {blockedOutputs.map((output) => (
            <li key={output}>{`${GENERATE_OUTPUT_LABELS[output]} can't be built for ${chosenPlatformLabels}. Choose a platform that supports it, or untick it.`}</li>
          ))}
        </ul>
      )}
      {chosen.includes('remediation') && (
        <div className="space-y-2 rounded-lg border border-border bg-panel p-4">
          <h3 className="text-sm font-semibold text-foreground">How to package remediations</h3>
          <RadioGroup
            aria-label="How to package remediations"
            value={remediationPackaging}
            onValueChange={(value) => onChooseRemediationPackaging(value as RemediationPackaging)}
            className="flex flex-wrap gap-1 rounded-lg border border-border bg-background p-1 sm:w-fit"
          >
            {PACKAGING_CHOICES.map((choice) => (
              <Radio.Root
                key={choice.value}
                value={choice.value}
                className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus-ring data-checked:bg-primary data-checked:text-primary-foreground data-checked:hover:bg-primary"
              >
                {choice.label}
              </Radio.Root>
            ))}
          </RadioGroup>
          <p className="text-sm text-muted-foreground">{PACKAGE_LIMIT_WARNING}</p>
        </div>
      )}
    </section>
  )
}
