import { useRef, type RefObject } from 'react'
import type { RuleRef } from '../../logic/selectionEntry'
import type { Rule } from '../../types/library'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { OdvFields, RevertValueButton } from './OdvFields'

const FIELD_SELECTOR = 'input, textarea, select'

export interface ReviewValuePopoverProps {
  ruleRef: RuleRef
  rule: Rule
  // The rule's title with its values filled in, so the popover names the rule it edits.
  ruleTitle: string
  triggerLabel: string
  highlightedBenchmarkLabels: ReadonlySet<string>
  // The value chip the popover points at; the trigger itself when the row has no chip.
  anchorRef?: RefObject<HTMLElement | null>
  // Undefined when the run has no values step to fall back to.
  onOpenValuesStep: (() => void) | undefined
}

export function ReviewValuePopover({ ruleRef, rule, ruleTitle, triggerLabel, highlightedBenchmarkLabels, anchorRef, onOpenValuesStep }: ReviewValuePopoverProps) {
  const fieldsRef = useRef<HTMLDivElement>(null)
  return (
    <Popover>
      <PopoverTrigger render={<Button type="button" variant="link" size="xs" className="h-auto px-0" />}>{triggerLabel}</PopoverTrigger>
      <PopoverContent
        align="start"
        anchor={anchorRef}
        data-testid="review-value-popover"
        aria-label={`Edit values for ${ruleTitle}`}
        initialFocus={() => fieldsRef.current?.querySelector<HTMLElement>(FIELD_SELECTOR) ?? true}
        className="w-96 space-y-3 p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 text-xs break-words text-muted-foreground">{ruleTitle}</p>
          <RevertValueButton ruleRef={ruleRef} rule={rule} />
        </div>
        <OdvFields ruleRef={ruleRef} rule={rule} highlightedBenchmarkLabels={highlightedBenchmarkLabels} containerRef={fieldsRef} />
        {onOpenValuesStep !== undefined && (
          <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onOpenValuesStep}>
            Open in Set values
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
