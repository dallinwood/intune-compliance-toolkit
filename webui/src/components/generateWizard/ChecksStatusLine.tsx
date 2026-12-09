import { CircleCheck, Info } from 'lucide-react'
import { Switch } from '@base-ui/react/switch'
import { pluralize } from '../../lib/format'
import type { GenerateCheck } from '../../logic/generateChecks'

export interface ChecksStatusLineProps {
  pending: boolean
  rulesNeedingValueCount: number
  rulesWithNotesCount: number
  // Checks that are about no single rule.
  generalChecks: readonly GenerateCheck[]
  showsOnlyRulesWithNotes: boolean
  onSetShowsOnlyRulesWithNotes: (shows: boolean) => void
}

// Nothing the checks find ever blocks the download; the per-rule detail lives on the rule rows.
export function ChecksStatusLine(props: ChecksStatusLineProps) {
  const { pending, rulesNeedingValueCount, rulesWithNotesCount, generalChecks, showsOnlyRulesWithNotes, onSetShowsOnlyRulesWithNotes } = props
  const counts = [
    rulesNeedingValueCount > 0 ? pluralize(rulesNeedingValueCount, 'rule needs a value', 'rules need a value') : null,
    rulesWithNotesCount > 0 ? pluralize(rulesWithNotesCount, 'rule has notes', 'rules have notes') : null,
  ].filter((part) => part !== null)

  return (
    <div data-testid="checks-status" className="space-y-2">
      {pending ? (
        <p className="text-sm text-muted-foreground">Running checks...</p>
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success-foreground" />
          <span className="font-medium text-foreground">No problems that block the download</span>
        </p>
      )}
      {counts.length > 0 && <p className="text-sm text-muted-foreground">{counts.join(' · ')}</p>}
      {generalChecks.map((check) => (
        <p key={check.id} className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{check.message}</span>
        </p>
      ))}
      <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
        <Switch.Root
          checked={showsOnlyRulesWithNotes}
          onCheckedChange={onSetShowsOnlyRulesWithNotes}
          aria-label="Show only rules with notes"
          className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-muted-foreground/40 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring data-checked:bg-primary"
        >
          <Switch.Thumb className="size-4 rounded-full bg-background shadow-sm transition-transform data-checked:translate-x-4" />
        </Switch.Root>
        Show only rules with notes
      </label>
    </div>
  )
}
