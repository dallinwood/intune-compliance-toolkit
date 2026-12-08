import { Check } from 'lucide-react'
import { useMemo } from 'react'
import type { FrameworkCard, FrameworkGroup } from '../../logic/generate/frameworkCatalog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const GROUP_HEADINGS: Record<FrameworkGroup, string> = {
  ASD: 'Australian Government · ASD',
  NIST: 'NIST',
  'Platform benchmarks': 'Platform benchmarks',
}

export interface FrameworkCardGridProps {
  cards: readonly FrameworkCard[]
  ruleCountByBenchmark: ReadonlyMap<string, number>
  chosenBenchmarks: readonly string[]
  platformLabel: string
  search: string
  onSearchChange: (search: string) => void
  onToggle: (benchmark: string) => void
}

export function FrameworkCardGrid({
  cards,
  ruleCountByBenchmark,
  chosenBenchmarks,
  platformLabel,
  search,
  onSearchChange,
  onToggle,
}: FrameworkCardGridProps) {
  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const matching = cards.filter((card) => needle === '' || card.label.toLowerCase().includes(needle))
    const cardsByGroup = new Map<FrameworkGroup, FrameworkCard[]>()
    for (const card of matching) {
      const groupCards = cardsByGroup.get(card.group) ?? []
      groupCards.push(card)
      cardsByGroup.set(card.group, groupCards)
    }
    return [...cardsByGroup]
  }, [cards, search])

  return (
    <div className="space-y-4">
      <Input
        type="search"
        aria-label="Search frameworks"
        placeholder="Search frameworks..."
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
      />
      {groups.length === 0 && <p className="text-sm text-muted-foreground">No frameworks match your search.</p>}
      {groups.map(([group, groupCards]) => (
        <div key={group} className="space-y-2">
          <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{GROUP_HEADINGS[group]}</h4>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {groupCards.map((card) => {
              const ruleCount = ruleCountByBenchmark.get(card.benchmark) ?? 0
              const hasRules = ruleCount > 0
              const isChosen = chosenBenchmarks.includes(card.benchmark)
              // A chosen card can drop to 0 rules (e.g. after turning related rules off); it must stay untickable.
              const isClickable = hasRules || isChosen
              return (
                <button
                  key={card.benchmark}
                  type="button"
                  aria-pressed={isChosen}
                  aria-disabled={isClickable ? undefined : true}
                  onClick={() => {
                    if (isClickable) onToggle(card.benchmark)
                  }}
                  className={cn(
                    'relative flex flex-col gap-1 rounded-lg border bg-panel p-3 pr-9 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                    isClickable ? 'cursor-pointer' : 'cursor-not-allowed',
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
                  <span className="text-sm font-semibold text-foreground">{card.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {hasRules ? `about ${ruleCount} rules` : `No ${platformLabel} rules mapped yet`}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
