import { useState } from 'react'
import type { FrameworkCard } from '../../logic/generate/frameworkCatalog'
import { GENERATE_PLATFORMS, platformById, type GenerateOutput, type GeneratePlatformId } from '../../logic/generate/platforms'
import { isPlatformSupported } from '../../logic/generate/registry'
import type { ScopeCounts } from '../../logic/generate/scope'
import type { WizardChoices } from '../../logic/generate/wizardState'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { cn } from '@/lib/utils'
import { FrameworkCardGrid } from './FrameworkCardGrid'
import { ScopeSummaryPanel } from './ScopeSummaryPanel'

const PILL_BASE = 'rounded-sm px-2 py-0.5 text-xs font-medium'

const EMPTY_COUNTS: ScopeCounts = { primary: 0, linked: 0, related: 0, automatableControls: 0, total: 0 }

export interface CoverStepProps {
  outputs: readonly GenerateOutput[]
  platform: GeneratePlatformId | null
  mode: WizardChoices['mode']
  benchmarks: readonly string[]
  followRelated: boolean
  selectedCount: number
  cards: readonly FrameworkCard[]
  ruleCountByBenchmark: ReadonlyMap<string, number>
  counts: ScopeCounts | null
  onChoosePlatform: (platform: GeneratePlatformId) => void
  onChooseMode: (mode: WizardChoices['mode']) => void
  onToggleBenchmark: (benchmark: string) => void
  onSetFollowRelated: (followRelated: boolean) => void
}

interface SegmentButtonProps {
  isActive: boolean
  disabled?: boolean
  onClick: () => void
  children: string
}

function SegmentButton({ isActive, disabled, onClick, children }: SegmentButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-md px-4 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-60',
        isActive ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

export function CoverStep(props: CoverStepProps) {
  const { outputs, platform, mode, benchmarks, followRelated, selectedCount, cards, ruleCountByBenchmark, counts } = props
  const [search, setSearch] = useState('')
  const platformLabel = platform === null ? '' : platformById(platform).label
  const labelByBenchmark = new Map(cards.map((card) => [card.benchmark, card.label]))
  const chosenLabels = benchmarks.map((benchmark) => labelByBenchmark.get(benchmark) ?? benchmark)
  const chips = [...(platform === null ? [] : [platformLabel]), ...(mode === 'selected' ? ['My selected rules'] : chosenLabels)]
  const directLabel =
    mode === 'selected'
      ? 'Directly from your selected rules'
      : chosenLabels.length === 1
        ? `Directly from ${chosenLabels[0]}`
        : 'Directly from your frameworks'

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-foreground">What should it cover?</h2>
        <p className="text-sm text-muted-foreground">
          Choose frameworks and we will gather every automatable rule for you, or use rules you have picked by hand.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Coverage source" className="inline-flex gap-1 rounded-lg border border-border bg-panel p-1">
          <SegmentButton isActive={mode === 'frameworks'} onClick={() => props.onChooseMode('frameworks')}>
            Frameworks
          </SegmentButton>
          <SegmentButton isActive={mode === 'selected'} disabled={selectedCount === 0} onClick={() => props.onChooseMode('selected')}>
            {`My selected rules · ${selectedCount}`}
          </SegmentButton>
        </div>
        {selectedCount === 0 && <span className="text-sm text-muted-foreground">Select rules in the Frameworks tab first</span>}
      </div>

      <div className="space-y-2">
        <h3 className="text-base font-semibold text-foreground">Platform</h3>
        <p className="text-sm text-muted-foreground">Only rules that can be checked automatically on this platform are included.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {GENERATE_PLATFORMS.map((candidate) => {
            const isSupported = isPlatformSupported(candidate.id, outputs)
            const isChosen = platform === candidate.id
            return (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={isChosen}
                aria-disabled={isSupported ? undefined : true}
                onClick={() => {
                  if (isSupported) props.onChoosePlatform(candidate.id)
                }}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border bg-panel p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                  isSupported ? 'cursor-pointer' : 'cursor-not-allowed opacity-60',
                  isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary hover:bg-primary/15' : 'border-border',
                  isSupported && !isChosen && 'hover:bg-muted',
                )}
              >
                <span className="text-sm font-semibold text-foreground">{candidate.label}</span>
                {!isSupported && <span className={cn(PILL_BASE, 'bg-muted text-muted-foreground')}>Unsupported</span>}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          {mode === 'frameworks' ? (
            <div className="space-y-2">
              <h3 className="text-base font-semibold text-foreground">Frameworks</h3>
              <p className="text-sm text-muted-foreground">
                {platform === null
                  ? 'Choose a platform to see the frameworks that apply to it.'
                  : `Pick as many as you need. Numbers show about how many automatable ${platformLabel} rules each one brings in.`}
              </p>
              {platform !== null && (
                <FrameworkCardGrid
                  cards={cards}
                  ruleCountByBenchmark={ruleCountByBenchmark}
                  chosenBenchmarks={benchmarks}
                  platformLabel={platformLabel}
                  search={search}
                  onSearchChange={setSearch}
                  onToggle={props.onToggleBenchmark}
                />
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <h3 className="text-base font-semibold text-foreground">Your selected rules</h3>
              <p className="text-sm text-muted-foreground">
                {selectedCount} rules you picked in the Frameworks tab. Rules this platform cannot check automatically are left out.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-base font-semibold text-foreground">Mapping</h3>
            <RadioGroup
              aria-label="Mapping"
              value={followRelated ? 'related' : 'supported'}
              onValueChange={(value) => props.onSetFollowRelated(value === 'related')}
            >
              <div className="flex items-start gap-3">
                <RadioGroupItem id="mapping-supported" value="supported" className="mt-0.5" />
                <Label htmlFor="mapping-supported" className="flex flex-col items-start gap-0.5">
                  <span className="font-semibold">Supported rules only</span>
                  <span className="text-sm font-normal text-muted-foreground">Only rules that directly support a control in your frameworks.</span>
                </Label>
              </div>
              <div className="flex items-start gap-3">
                <RadioGroupItem id="mapping-related" value="related" className="mt-0.5" />
                <Label htmlFor="mapping-related" className="flex flex-col items-start gap-0.5">
                  <span className="font-semibold">Also follow related rules</span>
                  <span className="text-sm font-normal text-muted-foreground">Adds looser matches that are related to a control but do not support it outright.</span>
                </Label>
              </div>
            </RadioGroup>
          </div>
        </div>

        <div className="lg:sticky lg:top-0 lg:self-start">
          <ScopeSummaryPanel counts={counts ?? EMPTY_COUNTS} followRelated={followRelated} chips={chips} directLabel={directLabel} />
        </div>
      </div>
    </section>
  )
}
