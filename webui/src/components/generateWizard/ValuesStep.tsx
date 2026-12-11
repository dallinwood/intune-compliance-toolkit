import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import type { FetchedRule } from '../../hooks/useFetchedRules'
import type { RuleOverride, ScopedRule } from '../../logic/generate/scope'
import { benchmarkFill, defaultValuesFilter, neededEntries as neededEntriesOf, valueCounts, type BenchmarkFillEntry, type ValueCounts, type ValueRuleEntry } from '../../logic/generate/valueStep'
import { displayWithOdvs, usableOdvValues } from '../../logic/odv'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import type { SelectionMap } from '../../logic/selectionEntry'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { cn } from '@/lib/utils'
import { usePlatformOfRule } from '../../state/usePlatformOfRule'
import { LoadingIndicator, type LoadProgress } from './LoadingIndicator'
import { ValueRuleCard } from './ValueRuleCard'

export type ValuesFilter = 'needed' | 'all'

export interface ValuesStepProps {
  // Null while the rules are still being fetched.
  fetchedRules: readonly FetchedRule[] | null
  // Set while the rules are being fetched.
  loadProgress: LoadProgress | null
  failedCount: number
  scopedByRuleId: ReadonlyMap<string, ScopedRule>
  entries: readonly ValueRuleEntry[]
  selections: SelectionMap
  valuesFilter: ValuesFilter | null
  benchmarkLabels: ReadonlyMap<string, string>
  chosenBenchmarks: readonly string[]
  ruleOverrides: Readonly<Record<string, RuleOverride>>
  onFilterChange: (filter: ValuesFilter) => void
  onFill: (entries: readonly BenchmarkFillEntry[]) => void
  onSetRuleOverride: (ruleId: string, override: RuleOverride | null) => void
}

interface FilterChoiceProps {
  value: ValuesFilter
  title: string
  description: string
  count: number
  isAmber?: boolean
  isChosen: boolean
}

function FilterChoice({ value, title, description, count, isAmber, isChosen }: FilterChoiceProps) {
  return (
    <Label
      htmlFor={`values-filter-${value}`}
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-lg border bg-panel p-4 font-normal',
        isChosen ? 'border-primary bg-primary/10 ring-2 ring-primary' : 'border-border hover:bg-muted',
      )}
    >
      <RadioGroupItem id={`values-filter-${value}`} value={value} aria-label={title} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      <span className={cn('text-xl font-bold', isAmber && count > 0 ? 'text-warning-foreground' : 'text-foreground')}>{count}</span>
    </Label>
  )
}

function ValuesSummaryPanel({ counts }: { counts: ValueCounts }) {
  const total = Math.max(counts.default + counts.set + counts.needed + counts.leftOut, 1)
  const lines = [
    { label: 'Using a default', count: counts.default, testId: 'values-count-default' },
    { label: 'Set by you', count: counts.set, testId: 'values-count-set' },
    { label: 'Still needed', count: counts.needed, testId: 'values-count-needed' },
    ...(counts.leftOut > 0 ? [{ label: 'Left out', count: counts.leftOut, testId: 'values-count-left-out' }] : []),
  ]
  return (
    <aside aria-label="Values summary" className="space-y-3 rounded-lg border border-border bg-panel p-4">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Values</h3>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="bg-success-foreground" style={{ width: `${(counts.default / total) * 100}%` }} />
        <div className="bg-primary" style={{ width: `${(counts.set / total) * 100}%` }} />
        <div className="bg-warning-border" style={{ width: `${(counts.needed / total) * 100}%` }} />
      </div>
      <div className="space-y-1.5">
        {lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-3 border-t border-border pt-1.5 text-sm">
            <span className="text-muted-foreground">{line.label}</span>
            <span data-testid={line.testId} className="font-semibold text-foreground">
              {line.count}
            </span>
          </div>
        ))}
      </div>
      <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
        You can continue now. Rules still missing a value are listed in the review step and left out of the download until you fill them in.
      </p>
    </aside>
  )
}

export function ValuesStep(props: ValuesStepProps) {
  const { fetchedRules, entries, selections, benchmarkLabels, chosenBenchmarks, ruleOverrides, valuesFilter, onFilterChange } = props
  const platformOfRule = usePlatformOfRule()
  const [search, setSearch] = useState('')
  // Undefined until the user toggles a card, so the first rule that needed a value starts open and stays open while it is filled in.
  const [openRuleId, setOpenRuleId] = useState<string | null | undefined>(undefined)
  // A rule that needed a value stays listed after it is filled, otherwise its card would vanish on the first valid keystroke.
  const [everNeededRuleIds, setEverNeededRuleIds] = useState<ReadonlySet<string>>(new Set())

  const isLeftOut = (ruleId: string) => ruleOverrides[ruleId] === 'exclude'
  const neededEntries = neededEntriesOf(entries, ruleOverrides)
  const neededRuleIds = new Set(neededEntries.map((entry) => entry.ruleId))
  const isStillNeeded = (entry: ValueRuleEntry) => neededRuleIds.has(entry.ruleId)

  const newlyNeeded = neededEntries.filter((entry) => !everNeededRuleIds.has(entry.ruleId))
  if (newlyNeeded.length > 0) setEverNeededRuleIds(new Set([...everNeededRuleIds, ...newlyNeeded.map((entry) => entry.ruleId)]))

  const openingFilter = defaultValuesFilter(neededEntries)
  const filter = valuesFilter ?? openingFilter
  // Saved once the rules are known so that filling the last needed value does not flip the list under the user.
  useEffect(() => {
    if (valuesFilter === null && entries.length > 0) onFilterChange(openingFilter)
  }, [valuesFilter, entries.length, openingFilter, onFilterChange])

  const fetchedById = new Map((fetchedRules ?? []).map((fetched) => [fetched.rule.id, fetched]))
  const searchText = search.trim().toLowerCase()

  const listedEntries = entries.filter((entry) => {
    const fetched = fetchedById.get(entry.ruleId)
    if (fetched === undefined) return false
    if (filter === 'needed' && !everNeededRuleIds.has(entry.ruleId) && !isStillNeeded(entry)) return false
    if (searchText === '') return true
    const title = displayWithOdvs(fetched.rule.title, usableOdvValues(fetched.rule, selections[entry.ruleId]?.odvValues ?? {}, platformOfRule(entry.ruleId)))
    return `${title} ${upstreamRuleId(entry.ruleId)}`.toLowerCase().includes(searchText)
  })

  const effectiveOpenRuleId = openRuleId === undefined ? (listedEntries.find((entry) => everNeededRuleIds.has(entry.ruleId))?.ruleId ?? null) : openRuleId

  const listedRuleIds = new Set(listedEntries.map((entry) => entry.ruleId))
  const listedFetchedRules = (fetchedRules ?? []).filter((fetched) => listedRuleIds.has(fetched.rule.id))
  const fillButtons = chosenBenchmarks
    .map((benchmark) => ({ benchmark, label: benchmarkLabels.get(benchmark) ?? benchmark, fill: listedFetchedRules.flatMap((fetched) => benchmarkFill([fetched], benchmark, selections, ruleOverrides, platformOfRule(fetched.rule.id))) }))
    .filter((button) => button.fill.length > 0)
  const highlightedBenchmarkLabels = new Set(chosenBenchmarks.map((benchmark) => benchmarkLabels.get(benchmark) ?? benchmark))

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-foreground">Set your organisation&apos;s values</h2>
        <p className="text-sm text-muted-foreground">
          Some rules check against a value you choose, like a minimum password length. Values you set here are saved, and used everywhere else in the toolkit too.
        </p>
      </div>

      <RadioGroup aria-label="Which rules to list" value={filter} onValueChange={(value) => onFilterChange(value as ValuesFilter)} className="grid-cols-1 md:grid-cols-2">
        <FilterChoice
          value="needed"
          title="Only rules that need a value"
          description="No default, so a value is required for the rule to be generated"
          count={neededEntries.length}
          isAmber
          isChosen={filter === 'needed'}
        />
        <FilterChoice
          value="all"
          title="All rules with values"
          description="Review or change defaults as well, e.g. to match your own policy"
          count={entries.length}
          isChosen={filter === 'all'}
        />
      </RadioGroup>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Search rules" placeholder="Search rules" value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" />
            </div>
            {fillButtons.map((button) => (
              <Button key={button.benchmark} type="button" variant="outline" size="sm" onClick={() => props.onFill(button.fill)}>
                {`Fill all with: ${button.label} values`}
              </Button>
            ))}
          </div>

          {fetchedRules === null && <LoadingIndicator label="Loading rules…" progress={props.loadProgress ?? undefined} skeletonRowCount={3} />}
          {props.failedCount > 0 && (
            <p role="alert" className="text-sm text-destructive">
              {props.failedCount} rules could not be loaded and are not listed.
            </p>
          )}
          {fetchedRules !== null && listedEntries.length === 0 && (
            <p className="rounded-lg border border-border bg-panel p-4 text-sm text-muted-foreground">
              {searchText === '' && filter === 'needed' ? 'Every rule has a value. Switch to "All rules with values" to review them.' : 'No rules match.'}
            </p>
          )}
          <ul className="space-y-3">
            {listedEntries.map((entry) => {
              const fetched = fetchedById.get(entry.ruleId)
              const scopedRule = props.scopedByRuleId.get(entry.ruleId)
              if (fetched === undefined || scopedRule === undefined) return null
              return (
                <ValueRuleCard
                  key={entry.ruleId}
                  ruleRef={fetched.ref}
                  rule={fetched.rule}
                  scopedRule={scopedRule}
                  entry={entry}
                  expanded={entry.ruleId === effectiveOpenRuleId}
                  excluded={isLeftOut(entry.ruleId)}
                  highlightedBenchmarkLabels={highlightedBenchmarkLabels}
                  onToggle={() => setOpenRuleId(entry.ruleId === effectiveOpenRuleId ? null : entry.ruleId)}
                  onSetExcluded={(excluded) => props.onSetRuleOverride(entry.ruleId, excluded ? 'exclude' : null)}
                />
              )
            })}
          </ul>
        </div>
        <div className="lg:sticky lg:top-0 lg:self-start">
          <ValuesSummaryPanel counts={valueCounts(entries, ruleOverrides)} />
        </div>
      </div>
    </section>
  )
}
