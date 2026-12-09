import { Check } from 'lucide-react'
import type { FrameworkOption } from '../../logic/generate/frameworkCatalog'
import { cn } from '@/lib/utils'

export interface BenchmarkChipsProps {
  chosenOptions: readonly FrameworkOption[]
  // Rule counts by framework source name, then benchmark code.
  benchmarkCounts: ReadonlyMap<string, ReadonlyMap<string, number>>
  chosenBenchmarks: readonly string[]
  onToggle: (benchmark: string) => void
}

export function BenchmarkChips({ chosenOptions, benchmarkCounts, chosenBenchmarks, onToggle }: BenchmarkChipsProps) {
  const groups = chosenOptions
    .map((option) => ({
      option,
      chips: option.benchmarks
        .map((benchmark) => ({ ...benchmark, count: benchmarkCounts.get(option.sourceName)?.get(benchmark.code) ?? 0 }))
        .filter((chip) => chip.count > 0 || chosenBenchmarks.includes(chip.code)),
    }))
    .filter((group) => group.chips.length > 0)

  return (
    <div data-testid="benchmarks-section" className="space-y-2">
      <h3 className="text-base font-semibold text-foreground">
        Benchmarks <span className="text-sm font-normal text-muted-foreground">· optional</span>
      </h3>
      <p className="text-sm text-muted-foreground">
        Only benchmarks from the frameworks you selected. Choose some to narrow a framework down; all benchmarks from a framework will be included if none are selected.
      </p>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">The frameworks you selected have no benchmarks to narrow them by.</p>}
      {groups.map(({ option, chips }) => (
        <div key={option.sourceName} className="space-y-1.5">
          <h4 className="text-sm font-semibold text-foreground">{option.label}</h4>
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => {
              const isChosen = chosenBenchmarks.includes(chip.code)
              return (
                <button
                  key={chip.code}
                  type="button"
                  data-testid="benchmark-chip"
                  aria-pressed={isChosen}
                  onClick={() => onToggle(chip.code)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border bg-panel px-3 py-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                    chip.count === 0 && 'opacity-60',
                    isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary hover:bg-primary/15' : 'border-border hover:bg-muted',
                  )}
                >
                  {isChosen && <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />}
                  <span className="font-medium text-foreground">{chip.label}</span>
                  <span className="text-xs text-muted-foreground">{`~${chip.count}`}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
