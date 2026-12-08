import type { ScopedRule } from '../../logic/generate/scope'
import type { OdvStatus, ValueRuleEntry } from '../../logic/generate/valueStep'
import { displayWithOdvs, odvQuickPicks, odvSubstitutionMode, usableOdvValues } from '../../logic/odv'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import { chainText } from '../../logic/supportingChecks'
import type { OdvValues, RuleRef } from '../../logic/selectionEntry'
import { useSelectionStore } from '../../state/selectionStore'
import { useVocabularyIndex } from '../../state/vocabularyContext'
import type { Rule } from '../../types/library'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { OrgDefinedValueInput } from '../rules/OrgDefinedValueInput'

const NO_STORED_VALUES: OdvValues = {}

const STATUS_BADGE: Record<OdvStatus, { label: string; className: string }> = {
  needed: { label: 'Needs a value', className: 'bg-warning text-warning-foreground' },
  default: { label: 'Default', className: 'bg-success text-success-foreground' },
  set: { label: 'Set by you', className: 'bg-primary/10 text-primary' },
}

function relationLine(scopedRule: ScopedRule): string | null {
  const [shortestPath] = [...scopedRule.supports].sort((left, right) => left.path.length - right.path.length)
  if (shortestPath === undefined) return null
  const anchorLabels = scopedRule.supports.map((support) => upstreamRuleId(support.controlId))
  const isDirect = shortestPath.path.length === 1
  if (scopedRule.placement === 'primary') {
    return isDirect ? `supports ${anchorLabels.join(', ')}` : chainText(shortestPath.path, upstreamRuleId)
  }
  return `linked via ${chainText(shortestPath.path, upstreamRuleId)}`
}

export interface ValueRuleCardProps {
  ruleRef: RuleRef
  rule: Rule
  scopedRule: ScopedRule
  entry: ValueRuleEntry
  collapsed: boolean
  excluded: boolean
  highlightedBenchmarkLabels: ReadonlySet<string>
  onChange: () => void
  onSetExcluded: (excluded: boolean) => void
}

export function ValueRuleCard({ ruleRef, rule, scopedRule, entry, collapsed, excluded, highlightedBenchmarkLabels, onChange, onSetExcluded }: ValueRuleCardProps) {
  const storedValues = useSelectionStore((store) => store.selections[rule.id]?.odvValues ?? NO_STORED_VALUES)
  const setOdvValue = useSelectionStore((store) => store.setOdvValue)
  const clearOdvValue = useSelectionStore((store) => store.clearOdvValue)
  const vocabularyIndex = useVocabularyIndex()

  const usableValues = usableOdvValues(rule, storedValues)
  const title = displayWithOdvs(rule.title, usableValues)
  const badge = excluded ? { label: 'Left out', className: 'bg-muted text-muted-foreground' } : STATUS_BADGE[entry.status]
  const relation = relationLine(scopedRule)
  const hasNeededWithoutSuggestion = rule.odvs.some(
    (odv) => entry.odvStatuses.some((odvStatus) => odvStatus.name === odv.name && odvStatus.status === 'needed') && odvQuickPicks(odv, vocabularyIndex).length === 0,
  )

  const heading = (
    <div className="min-w-0 flex-1 space-y-0.5">
      <p className="text-sm font-semibold break-words text-foreground">{title}</p>
      <p className="text-xs break-words text-muted-foreground">
        <span className="font-mono break-all">{upstreamRuleId(rule.id)}</span>
        {relation !== null && ` · ${relation}`}
      </p>
    </div>
  )
  const badgeElement = <span className={cn('shrink-0 rounded-sm px-2 py-0.5 text-xs font-medium', badge.className)}>{badge.label}</span>

  if (collapsed) {
    const chipText = Object.values(usableValues).map(String).join(', ')
    return (
      <li data-testid="value-rule-card" data-rule-id={rule.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border border-l-4 border-l-success-foreground bg-panel p-3">
        {heading}
        {chipText !== '' && <span className="max-w-full truncate rounded-sm bg-muted px-2 py-0.5 font-mono text-xs text-foreground">{chipText}</span>}
        {badgeElement}
        <Button type="button" size="xs" variant="ghost" onClick={onChange}>
          Change
        </Button>
      </li>
    )
  }

  return (
    <li
      data-testid="value-rule-card"
      data-rule-id={rule.id}
      className={cn('space-y-3 rounded-lg border border-border border-l-4 bg-panel p-4', entry.status === 'needed' && !excluded ? 'border-l-warning-border' : 'border-l-success-foreground')}
    >
      <div className="flex flex-wrap items-start gap-3">
        {heading}
        {badgeElement}
      </div>
      <div className="space-y-4">
        {rule.odvs.map((odv) => (
          <OrgDefinedValueInput
            key={odv.name}
            ruleId={rule.id}
            odvName={odv.name}
            odv={odv}
            mode={odvSubstitutionMode(rule, odv)}
            storedValue={Object.hasOwn(storedValues, odv.name) ? storedValues[odv.name] : null}
            onCommit={(value) => setOdvValue(ruleRef, odv.name, value)}
            onClear={() => clearOdvValue(ruleRef, odv.name)}
            highlightedBenchmarkLabels={highlightedBenchmarkLabels}
          />
        ))}
      </div>
      {hasNeededWithoutSuggestion && (
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">No framework suggests a value for this one.</p>
          <Button type="button" size="sm" variant="outline" aria-pressed={excluded} onClick={() => onSetExcluded(!excluded)}>
            {excluded ? 'Left out of the download (undo)' : 'Leave this rule out of the download'}
          </Button>
        </div>
      )}
    </li>
  )
}
