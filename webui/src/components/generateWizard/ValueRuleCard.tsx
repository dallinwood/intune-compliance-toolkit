import { useEffect, useRef, type MouseEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { scopedRuleRelation, type ScopedRule } from '../../logic/generate/scope'
import { ruleValueLabel, type ValueLabelKind, type ValueRuleEntry } from '../../logic/generate/valueStep'
import { displayWithOdvs, odvQuickPicks, odvSubstitutionMode, usableOdvValues } from '../../logic/odv'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import type { OdvValues, RuleRef } from '../../logic/selectionEntry'
import { useSelectionStore } from '../../state/selectionStore'
import { useVocabularyIndex } from '../../state/vocabularyContext'
import type { Rule } from '../../types/library'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { OrgDefinedValueInput } from '../rules/OrgDefinedValueInput'

const NO_STORED_VALUES: OdvValues = {}
const FIELD_SELECTOR = 'input, textarea, select'

const LABEL_KIND_CLASS: Record<ValueLabelKind, string> = {
  default: 'bg-success text-success-foreground',
  preset: 'bg-primary/15 text-foreground ring-1 ring-primary/50',
  custom: 'border border-border bg-muted text-foreground',
}

export interface ValueRuleCardProps {
  ruleRef: RuleRef
  rule: Rule
  scopedRule: ScopedRule
  entry: ValueRuleEntry
  expanded: boolean
  excluded: boolean
  highlightedBenchmarkLabels: ReadonlySet<string>
  onToggle: () => void
  onSetExcluded: (excluded: boolean) => void
}

export function ValueRuleCard({ ruleRef, rule, scopedRule, entry, expanded, excluded, highlightedBenchmarkLabels, onToggle, onSetExcluded }: ValueRuleCardProps) {
  const storedValues = useSelectionStore((store) => store.selections[rule.id]?.odvValues ?? NO_STORED_VALUES)
  const setOdvValue = useSelectionStore((store) => store.setOdvValue)
  const clearOdvValue = useSelectionStore((store) => store.clearOdvValue)
  const vocabularyIndex = useVocabularyIndex()
  const fieldsRef = useRef<HTMLDivElement>(null)
  const focusFieldOnOpenRef = useRef(false)

  // A keyboard click has detail 0 and must leave focus on the header; only a pointer
  // click means "I want to edit this value", so only it moves focus into the field.
  function toggleFromClick(event: MouseEvent) {
    focusFieldOnOpenRef.current = !expanded && event.detail > 0
    onToggle()
  }

  // The value chip and Change button unmount when the card opens, so focus has nowhere to stay
  // and moves into the field whether the click came from a pointer or the keyboard.
  function openAndFocusField() {
    focusFieldOnOpenRef.current = true
    onToggle()
  }

  useEffect(() => {
    if (expanded && focusFieldOnOpenRef.current) {
      fieldsRef.current?.querySelector<HTMLElement>(FIELD_SELECTOR)?.focus()
    }
    focusFieldOnOpenRef.current = false
  }, [expanded])

  const usableValues = usableOdvValues(rule, storedValues)
  const title = displayWithOdvs(rule.title, usableValues)
  const valueLabel = ruleValueLabel(rule, storedValues, vocabularyIndex)
  const badge = excluded
    ? { label: 'Left out', className: 'bg-muted text-muted-foreground' }
    : entry.status === 'needed'
      ? { label: 'Needs a value', className: 'bg-warning text-warning-foreground' }
      : { label: valueLabel.label, className: LABEL_KIND_CLASS[valueLabel.kind] }
  const hasStoredValue = rule.odvs.some((odv) => Object.hasOwn(storedValues, odv.name))
  const relation = scopedRuleRelation(scopedRule)
  const hasNeededWithoutSuggestion = rule.odvs.some(
    (odv) => entry.odvStatuses.some((odvStatus) => odvStatus.name === odv.name && odvStatus.status === 'needed') && odvQuickPicks(odv, vocabularyIndex).length === 0,
  )

  const heading = (
    <button type="button" aria-expanded={expanded} onClick={toggleFromClick} className="min-w-40 flex-1 space-y-0.5 rounded-sm text-left">
      <span className="block text-sm font-semibold break-words text-foreground">{title}</span>
      <span className="block text-xs break-words text-muted-foreground">
        <span className="font-mono break-all">{upstreamRuleId(rule.id)}</span>
        {relation !== null && ` · ${relation}`}
      </span>
    </button>
  )
  const badgeElement = <span className={cn('shrink-0 rounded-sm px-2 py-0.5 text-xs font-medium', badge.className)}>{badge.label}</span>
  const revertButton = hasStoredValue && (
    <Button
      type="button"
      size="icon-xs"
      variant="ghost"
      aria-label="Revert to default"
      title="Revert to default"
      onClick={() => rule.odvs.forEach((odv) => clearOdvValue(ruleRef, odv.name))}
    >
      <RotateCcw aria-hidden="true" />
    </Button>
  )

  const chipText = Object.values(usableValues).map(String).join(', ')
  const isNeededUnresolved = entry.status === 'needed' && !excluded

  return (
    <li
      data-testid="value-rule-card"
      data-rule-id={rule.id}
      className={cn('rounded-lg border border-border border-l-4 bg-panel', expanded ? 'space-y-3 p-4' : 'p-3', isNeededUnresolved ? 'border-l-warning-border' : 'border-l-success-foreground')}
    >
      <div className={cn('flex flex-wrap gap-3', expanded ? 'items-start' : 'items-center')}>
        {heading}
        {!expanded && chipText !== '' && (
          <button
            type="button"
            data-testid="value-chip"
            title={chipText}
            onClick={openAndFocusField}
            className="max-w-full min-w-0 cursor-pointer truncate rounded-sm bg-muted px-2 py-0.5 font-mono text-xs text-foreground"
          >
            {chipText}
          </button>
        )}
        {!expanded && chipText === '' && <span className="text-xs text-muted-foreground">No value yet</span>}
        {badgeElement}
        {revertButton}
        {!expanded && (
          <Button type="button" size="xs" variant="ghost" onClick={openAndFocusField}>
            Change
          </Button>
        )}
      </div>
      {expanded && (
        <>
          <div ref={fieldsRef} className="space-y-4">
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
        </>
      )}
    </li>
  )
}
