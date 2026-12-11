import type { FrameworkOption } from '../../logic/generate/frameworkCatalog'
import type { GenerateOutput, GeneratePlatformId } from '../../logic/generate/platforms'
import { platformGroupById, platformGroups } from '../../logic/platformGroups'
import { isPlatformSupported } from '../../logic/generate/registry'
import { SELECTED_RULES_GROUP, type CoverageBreakdown } from '../../logic/generate/scope'
import type { WizardChoices } from '../../logic/generate/wizardState'
import { cn } from '@/lib/utils'
import { BenchmarkChips } from './BenchmarkChips'
import { FrameworkCardGrid } from './FrameworkCardGrid'
import { MappingSwitch } from './MappingSwitch'
import { ScopeSummaryPanel } from './ScopeSummaryPanel'

const PILL_BASE = 'rounded-sm px-2 py-0.5 text-xs font-medium'

const EMPTY_BREAKDOWN: CoverageBreakdown = { byGroup: [], linkedByGroup: [], overlap: 0, direct: 0, linked: 0, related: 0, automatableControls: 0 }

export interface CoverStepProps {
  outputs: readonly GenerateOutput[]
  // The first chosen platform, named on the framework cards until the platform choice moves to step 1.
  platform: GeneratePlatformId | null
  platforms: readonly GeneratePlatformId[]
  mode: WizardChoices['mode']
  frameworks: readonly string[]
  benchmarks: readonly string[]
  followRelated: boolean
  selectedCount: number
  options: readonly FrameworkOption[]
  ruleCountByFramework: ReadonlyMap<string, number>
  // Rule counts by framework source name, then benchmark code.
  ruleCountByBenchmark: ReadonlyMap<string, ReadonlyMap<string, number>>
  total: number
  breakdown: CoverageBreakdown | null
  onTogglePlatform: (platform: GeneratePlatformId) => void
  onChooseMode: (mode: WizardChoices['mode']) => void
  onToggleFramework: (sourceName: string) => void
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
  const { outputs, platform, mode, frameworks, benchmarks, followRelated, selectedCount, options, total, breakdown } = props
  const platformLabel = platform === null ? '' : platformGroupById(platform).label

  const optionBySource = new Map(options.map((option) => [option.sourceName, option]))
  const benchmarkLabelByCode = new Map(options.flatMap((option) => option.benchmarks.map((benchmark) => [benchmark.code, benchmark.label] as const)))
  const frameworkLabel = (framework: string): string => (framework === SELECTED_RULES_GROUP ? 'Your selected rules' : (optionBySource.get(framework)?.label ?? framework))
  const benchmarkLabel = (benchmark: string): string => benchmarkLabelByCode.get(benchmark) ?? benchmark
  const chosenOptions = options.filter((option) => frameworks.includes(option.sourceName))

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-foreground">What should it cover?</h2>
            <p className="text-sm text-muted-foreground">
              Choose frameworks, then narrow them with benchmarks if you want to. Only rules that can be checked automatically are counted.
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
        </div>
        <MappingSwitch followRelated={followRelated} onSetFollowRelated={props.onSetFollowRelated} />
      </div>

      <div className="space-y-2">
        <h3 className="text-base font-semibold text-foreground">Platform</h3>
        <p className="text-sm text-muted-foreground">Only rules that can be checked automatically on this platform are included.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {platformGroups().map((candidate) => {
            const isSupported = isPlatformSupported(candidate.id, outputs)
            const isChosen = props.platforms.includes(candidate.id)
            return (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={isChosen}
                aria-disabled={isSupported ? undefined : true}
                onClick={() => {
                  if (isSupported) props.onTogglePlatform(candidate.id)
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
            <>
              <div className="space-y-2">
                <h3 className="text-base font-semibold text-foreground">Frameworks</h3>
                <p className="text-sm text-muted-foreground">
                  {platform === null
                    ? 'Choose a platform to see the frameworks that apply to it.'
                    : 'Pick one or more. A framework with no benchmark chosen covers all of it.'}
                </p>
                {platform !== null && (
                  <FrameworkCardGrid
                    options={options}
                    ruleCountByFramework={props.ruleCountByFramework}
                    chosenFrameworks={frameworks}
                    platformLabel={platformLabel}
                    onToggle={props.onToggleFramework}
                  />
                )}
              </div>
              {platform !== null && chosenOptions.length > 0 && (
                <BenchmarkChips
                  chosenOptions={chosenOptions}
                  benchmarkCounts={props.ruleCountByBenchmark}
                  chosenBenchmarks={benchmarks}
                  onToggle={props.onToggleBenchmark}
                />
              )}
            </>
          ) : (
            <div className="space-y-2">
              <h3 className="text-base font-semibold text-foreground">Your selected rules</h3>
              <p className="text-sm text-muted-foreground">
                {selectedCount} rules you picked in the Frameworks tab. Rules this platform cannot check automatically are left out.
              </p>
            </div>
          )}
        </div>

        {/* In frameworks mode, lg:mt-[3.75rem] is the "Frameworks" heading and its hint (24px + 8px + 20px + 8px), so this box starts level with the first card. */}
        <div className={cn('lg:sticky lg:top-0 lg:self-start', mode === 'frameworks' && 'lg:mt-[3.75rem]')}>
          <ScopeSummaryPanel
            total={total}
            platformLabel={platformLabel}
            breakdown={breakdown ?? EMPTY_BREAKDOWN}
            followRelated={followRelated}
            isSelectedMode={mode === 'selected'}
            frameworkLabel={frameworkLabel}
            benchmarkLabel={benchmarkLabel}
          />
        </div>
      </div>
    </section>
  )
}
