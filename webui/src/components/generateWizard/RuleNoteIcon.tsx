import { StickyNote, TriangleAlert } from 'lucide-react'
import type { GenerateCheckId } from '../../logic/generateChecks'
import { NOTE_ICON_LABELS, topSeverity, type RuleNote } from '../../logic/generate/ruleNotes'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

// For a rule mSCP maps to no macOS version: whether the user included it for every version anyway.
export interface AllVersionsChoice {
  included: boolean
  onSetIncluded: (include: boolean) => void
}

export interface RuleNoteIconProps {
  notes: readonly RuleNote[]
  // Undefined when the run has no values step to go back to.
  onSetValues: (() => void) | undefined
  // Undefined when the rule cannot be included for all macOS versions.
  allVersions?: AllVersionsChoice
}

const ACTION_LABELS: Partial<Record<GenerateCheckId, string>> = { 'organization-value': 'Set values' }

export function RuleNoteIcon({ notes, onSetValues, allVersions }: RuleNoteIconProps) {
  const severity = topSeverity(notes)
  const Icon = severity === 'warning' ? TriangleAlert : StickyNote
  const label = `${NOTE_ICON_LABELS[severity]}: ${notes.length === 1 ? '1 note' : `${notes.length} notes`} on this rule`
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        data-testid="rule-note-icon"
        aria-label={label}
        className={cn(
          'grid size-5 shrink-0 cursor-pointer place-content-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
          severity === 'warning' ? 'bg-warning text-warning-foreground' : 'bg-muted text-foreground',
        )}
      >
        <Icon aria-hidden="true" className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" data-testid="rule-note-popover" aria-label={NOTE_ICON_LABELS[severity]} className="w-80 space-y-3 p-3">
        {notes.map((note, position) => {
          const actionLabel = ACTION_LABELS[note.checkId]
          return (
            <div key={`${note.checkId}-${position}`} className="space-y-1">
              <p className="flex items-start gap-1.5 text-sm text-foreground">
                {note.severity === 'warning' && <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-foreground" />}
                <span className="min-w-0 break-words">{note.message}</span>
              </p>
              {note.detail !== null && <p className="text-xs break-words text-muted-foreground">{note.detail}</p>}
              {actionLabel !== undefined && onSetValues !== undefined && (
                <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onSetValues}>
                  {actionLabel}
                </Button>
              )}
              {note.checkId === 'no-macos-version' && allVersions !== undefined && (
                <Label className="flex cursor-pointer items-center gap-2 pt-1 text-sm font-normal text-foreground">
                  <Checkbox checked={allVersions.included} onCheckedChange={(checked) => allVersions.onSetIncluded(checked)} />
                  Include for all macOS versions
                </Label>
              )}
              {note.checkId === 'included-for-all-versions' && allVersions !== undefined && (
                <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={() => allVersions.onSetIncluded(false)}>
                  Leave out again
                </Button>
              )}
            </div>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}
