import { Check } from 'lucide-react'
import type { FrameworkOption } from '../../logic/generate/frameworkCatalog'
import { cn } from '@/lib/utils'

export interface FrameworkCardGridProps {
  options: readonly FrameworkOption[]
  ruleCountByFramework: ReadonlyMap<string, number>
  chosenFrameworks: readonly string[]
  platformLabel: string
  onToggle: (sourceName: string) => void
}

function tagFor(option: FrameworkOption): string {
  if (option.kind === 'platform') return 'Platform baseline'
  if (option.benchmarks.length === 0) return 'No benchmarks'
  return option.benchmarks.length === 1 ? '1 benchmark' : `${option.benchmarks.length} benchmarks`
}

export function FrameworkCardGrid({ options, ruleCountByFramework, chosenFrameworks, platformLabel, onToggle }: FrameworkCardGridProps) {
  // A chosen framework can drop to 0 rules (for example after turning related rules off); it stays so it can be unticked.
  const visibleOptions = options.filter(
    (option) => (ruleCountByFramework.get(option.sourceName) ?? 0) > 0 || chosenFrameworks.includes(option.sourceName),
  )
  if (visibleOptions.length === 0) return <p className="text-sm text-muted-foreground">No frameworks bring {platformLabel} rules yet.</p>

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {visibleOptions.map((option) => {
        const ruleCount = ruleCountByFramework.get(option.sourceName) ?? 0
        const hasRules = ruleCount > 0
        const isChosen = chosenFrameworks.includes(option.sourceName)
        const throughMappings = option.kind === 'control' ? ' through mappings' : ''
        return (
          <button
            key={option.sourceName}
            type="button"
            data-testid="framework-card"
            aria-pressed={isChosen}
            onClick={() => onToggle(option.sourceName)}
            className={cn(
              'relative flex cursor-pointer flex-col items-start gap-1 rounded-lg border bg-panel p-3 pr-9 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
              !hasRules && 'opacity-60',
              isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary hover:bg-primary/15' : 'border-border',
              hasRules && !isChosen && 'hover:bg-muted',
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
            <span className="text-sm font-semibold text-foreground">{option.label}</span>
            <span className="text-xs text-muted-foreground">
              {hasRules ? `about ${ruleCount} ${platformLabel} rules${throughMappings}` : `No ${platformLabel} rules mapped yet`}
            </span>
            <span className="rounded-sm bg-muted px-2 py-0.5 text-xs font-medium text-foreground">{tagFor(option)}</span>
          </button>
        )
      })}
    </div>
  )
}
