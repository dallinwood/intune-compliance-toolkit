import { useId, useRef, useState } from 'react'
import type { GenerateOutput } from '../../logic/generate/platforms'
import type { ScopedRule } from '../../logic/generate/scope'
import { StickyNote, TriangleAlert } from 'lucide-react'
import { pluralize } from '../../lib/format'
import { NOTE_ICON_LABELS, matchesRuleFilter, type NotesFilter, type RuleNote } from '../../logic/generate/ruleNotes'
import { upstreamRuleId } from '../../logic/ruleDisplay'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { RuleRef } from '../../logic/selectionEntry'
import type { ValueLabel } from '../../logic/generate/valueStep'
import type { Rule } from '../../types/library'
import { ReviewValuePopover } from './ReviewValuePopover'
import { RuleNoteIcon, type RuleIncludeChoice } from './RuleNoteIcon'
import { ReviewRuleWindow } from './ReviewRuleWindow'
import { OUTPUT_MARKERS, isInDownload } from './reviewRuleOutputs'
import { LABEL_KIND_CLASS } from './valueLabelStyles'

const COLLAPSED_ROW_COUNT = 10

const EMPTY_LIST_MESSAGES: Record<NotesFilter, string> = {
  all: 'No rules here.',
  notes: 'No rules with notes here.',
  warnings: 'No rules with warnings here.',
  'not-in-download': 'No rules left out of the download here.',
}

// What the row needs to edit the rule's organisation values in place.
export interface ReviewValueEditor {
  ruleRef: RuleRef
  rule: Rule
  valueLabel: ValueLabel
}

export interface ReviewRuleView {
  scopedRule: ScopedRule
  // Undefined while the rule is still loading, when there is nothing to open yet.
  ruleRef?: RuleRef
  title: string
  relation: string | null
  removedByYou: boolean
  needsValue: boolean
  valueChip: string | null
  valueEditor?: ReviewValueEditor
  notes: readonly RuleNote[]
  // Why the generator leaves the rule out of the download, whatever its scope choice says.
  leftOutReason: string | null
  // Listed, but the download will not contain it: it needs a value, can't be generated, or lists no macOS version.
  notInDownload: boolean
  // Set for a rule left out by default that the user may include (no macOS version, runs as SYSTEM on user settings),
  // whether or not they did.
  includeChoice?: RuleIncludeChoice
}

export interface ReviewRuleListProps {
  rules: readonly ReviewRuleView[]
  outputs: readonly GenerateOutput[]
  onSetIncluded: (scopedRule: ScopedRule, included: boolean) => void
  // Undefined when the run has no values step to go back to.
  onChangeValues: (() => void) | undefined
  notesFilter: NotesFilter
  highlightedBenchmarkLabels: ReadonlySet<string>
}

function OutputMarkers({ outputs, ruleOutputs }: { outputs: readonly GenerateOutput[]; ruleOutputs: readonly GenerateOutput[] }) {
  return (
    <span className="flex shrink-0 gap-1">
      {outputs.map((output) => {
        const marker = OUTPUT_MARKERS[output]
        const isIn = ruleOutputs.includes(output)
        const description = `${marker.label}: ${isIn ? 'included' : 'not available'}`
        return (
          <span
            key={output}
            title={description}
            className={cn(
              'grid size-5 place-content-center rounded-sm text-[0.6875rem] font-bold',
              isIn ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
            )}
          >
            <span aria-hidden="true">{marker.letter}</span>
            <span className="sr-only">{description}</span>
          </span>
        )
      })}
    </span>
  )
}

function ReviewRuleRow({
  rule,
  outputs,
  onSetIncluded,
  onChangeValues,
  highlightedBenchmarkLabels,
  onOpenDetails,
}: { rule: ReviewRuleView; onOpenDetails: (ruleId: string) => void } & Omit<ReviewRuleListProps, 'rules' | 'notesFilter'>) {
  const { scopedRule } = rule
  const chipRef = useRef<HTMLSpanElement>(null)
  const reasonId = useId()
  const upstreamId = upstreamRuleId(scopedRule.ruleId)
  const explanation = [upstreamId, rule.relation, rule.removedByYou ? 'removed by you' : null].filter((part) => part !== null).join(' · ')
  const isBlocked = rule.leftOutReason !== null
  const isIncluded = isInDownload(rule)
  // Ticking a rejected rule can only mean taking its include choice; any other rejection cannot be undone here.
  const setIncluded = (checked: boolean) => {
    if (rule.includeChoice !== undefined && (isBlocked || rule.includeChoice.included)) rule.includeChoice.onSetIncluded(checked)
    else onSetIncluded(scopedRule, checked)
  }
  const titleClassName = cn('block text-sm break-words', isIncluded ? 'text-foreground' : 'text-muted-foreground', rule.removedByYou && 'line-through')
  return (
    <li
      data-testid="review-rule"
      data-rule-id={scopedRule.ruleId}
      className={cn('flex items-start gap-3 border-t border-border px-4 py-2.5', !isIncluded && 'bg-muted/40')}
    >
      <Checkbox
        checked={isIncluded}
        disabled={isBlocked && rule.includeChoice === undefined}
        onCheckedChange={setIncluded}
        aria-label={`Include ${upstreamId}`}
        aria-describedby={isBlocked ? reasonId : undefined}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1 space-y-1">
        {rule.ruleRef === undefined ? (
          <p data-testid="review-rule-title" className={titleClassName}>
            {rule.title}
          </p>
        ) : (
          <button
            type="button"
            data-testid="review-rule-title"
            aria-haspopup="dialog"
            className={cn(titleClassName, 'cursor-pointer rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring')}
            onClick={() => onOpenDetails(scopedRule.ruleId)}
          >
            {rule.title}
          </button>
        )}
        <p className="text-xs break-words text-muted-foreground">{explanation}</p>
        {isBlocked && (
          <p id={reasonId} data-testid="left-out-reason" className="text-xs break-words text-foreground">
            {rule.leftOutReason}
          </p>
        )}
        {(rule.valueChip !== null || rule.needsValue || scopedRule.viaRelated) && (
          <div className="flex flex-wrap items-center gap-2">
            {scopedRule.viaRelated && <Badge variant="secondary">Related</Badge>}
            {rule.needsValue && <Badge className="bg-warning text-warning-foreground">Needs a value</Badge>}
            {rule.valueChip !== null && !rule.needsValue && (
              <>
                <span
                  ref={chipRef}
                  data-testid="value-chip"
                  className="max-w-full truncate rounded-sm bg-muted px-2 py-0.5 font-mono text-xs text-foreground"
                >
                  {rule.valueChip}
                </span>
                {rule.valueEditor !== undefined && (
                  <span className={cn('shrink-0 rounded-sm px-2 py-0.5 text-xs font-medium', LABEL_KIND_CLASS[rule.valueEditor.valueLabel.kind])}>
                    {rule.valueEditor.valueLabel.label}
                  </span>
                )}
              </>
            )}
            {(rule.valueChip !== null || rule.needsValue) && rule.valueEditor !== undefined && (
              <ReviewValuePopover
                ruleRef={rule.valueEditor.ruleRef}
                rule={rule.valueEditor.rule}
                ruleTitle={rule.title}
                triggerLabel={rule.needsValue ? 'Set a value' : 'Change'}
                highlightedBenchmarkLabels={highlightedBenchmarkLabels}
                anchorRef={rule.needsValue ? undefined : chipRef}
                onOpenValuesStep={onChangeValues}
              />
            )}
            {(rule.valueChip !== null || rule.needsValue) && rule.valueEditor === undefined && onChangeValues !== undefined && (
              <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onChangeValues}>
                {rule.needsValue ? 'Set a value' : 'Change'}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {rule.notes.length > 0 && <RuleNoteIcon notes={rule.notes} onSetValues={onChangeValues} includeChoice={rule.includeChoice} />}
        {!isBlocked && <OutputMarkers outputs={outputs} ruleOutputs={scopedRule.outputs} />}
      </div>
    </li>
  )
}

function RuleLegend({ outputs, rules }: { outputs: readonly GenerateOutput[]; rules: readonly ReviewRuleView[] }) {
  const hasNote = rules.some((rule) => rule.notes.some((note) => note.severity === 'info'))
  const hasWarning = rules.some((rule) => rule.notes.some((note) => note.severity === 'warning'))
  return (
    <p data-testid="rule-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-xs text-muted-foreground">
      {outputs.map((output) => (
        <span key={output} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="grid size-4 place-content-center rounded-sm bg-primary/10 text-[0.625rem] font-bold text-primary">
            {OUTPUT_MARKERS[output].letter}
          </span>
          {`In the ${OUTPUT_MARKERS[output].label.toLowerCase()}`}
        </span>
      ))}
      {hasNote && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="grid size-4 place-content-center rounded-sm bg-muted text-foreground">
            <StickyNote className="size-3" />
          </span>
          {NOTE_ICON_LABELS.info}
        </span>
      )}
      {hasWarning && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="grid size-4 place-content-center rounded-sm bg-warning text-warning-foreground">
            <TriangleAlert className="size-3" />
          </span>
          {NOTE_ICON_LABELS.warning}
        </span>
      )}
    </p>
  )
}

// Rules found through a related link sit in their own sub-group after the rest.
export function ReviewRuleList({ rules, notesFilter, ...rowProps }: ReviewRuleListProps) {
  const [showsAll, setShowsAll] = useState(false)
  const [openRuleId, setOpenRuleId] = useState<string | null>(null)
  const openRule = rules.find((rule) => rule.scopedRule.ruleId === openRuleId)
  const listed = rules.filter((rule) => matchesRuleFilter(rule, notesFilter))
  const ordered = [...listed.filter((rule) => !rule.scopedRule.viaRelated), ...listed.filter((rule) => rule.scopedRule.viaRelated)]
  const shown = showsAll ? ordered : ordered.slice(0, COLLAPSED_ROW_COUNT)
  const shownSupporting = shown.filter((rule) => !rule.scopedRule.viaRelated)
  const shownRelated = shown.filter((rule) => rule.scopedRule.viaRelated)
  return (
    <>
      {ordered.length === 0 && (
        <p className="border-t border-border px-4 py-2.5 text-sm text-muted-foreground">
          {EMPTY_LIST_MESSAGES[notesFilter]}
        </p>
      )}
      <ul>
        {shownSupporting.map((rule) => (
          <ReviewRuleRow key={rule.scopedRule.ruleId} rule={rule} onOpenDetails={setOpenRuleId} {...rowProps} />
        ))}
      </ul>
      {shownRelated.length > 0 && (
        <>
          <p className="border-t border-border bg-muted/40 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Related</p>
          <ul>
            {shownRelated.map((rule) => (
              <ReviewRuleRow key={rule.scopedRule.ruleId} rule={rule} onOpenDetails={setOpenRuleId} {...rowProps} />
            ))}
          </ul>
        </>
      )}
      {ordered.length > COLLAPSED_ROW_COUNT && (
        <div className="border-t border-border px-4 py-2">
          <Button type="button" variant="link" size="xs" className="h-auto px-0" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)}>
            {showsAll ? 'Show fewer' : `Show all ${ordered.length} rules`}
          </Button>
        </div>
      )}
      <RuleLegend outputs={rowProps.outputs} rules={listed} />
      <ReviewRuleWindow rule={openRule} outputs={rowProps.outputs} onSetValues={rowProps.onChangeValues} onClose={() => setOpenRuleId(null)} />
    </>
  )
}

export interface ScopeGroupPanelProps extends Omit<ReviewRuleListProps, 'rules'> {
  label: string
  platformLabel: string
  rules: readonly ReviewRuleView[]
}

export function ScopeGroupPanel({ label, platformLabel, rules, ...listProps }: ScopeGroupPanelProps) {
  const includedCount = rules.filter(isInDownload).length
  return (
    <section data-testid="scope-group" aria-label={label} className="overflow-hidden rounded-lg border border-border bg-panel">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold break-words text-foreground">{label}</h4>
          <p className="text-xs text-muted-foreground">{pluralize(rules.length, `${platformLabel} rule`, `${platformLabel} rules`)}</p>
        </div>
        <Badge className="bg-primary/10 text-primary">{`${includedCount} of ${rules.length}`}</Badge>
      </div>
      <ReviewRuleList rules={rules} {...listProps} />
    </section>
  )
}
