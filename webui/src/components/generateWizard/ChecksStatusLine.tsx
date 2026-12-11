import { useId, type ReactNode } from 'react'
import { CircleCheck, Info, StickyNote, TriangleAlert } from 'lucide-react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { pluralize } from '../../lib/format'
import type { NotesFilter } from '../../logic/generate/ruleNotes'
import type { PlatformFilter } from '../../logic/generate/reviewRows'
import { NativeSelect } from '@/components/ui/native-select'
import type { GenerateCheck } from '../../logic/generateChecks'
import { LoadingIndicator } from './LoadingIndicator'

export interface ChecksStatusLineProps {
  pending: boolean
  rulesNeedingValueCount: number
  rulesWithNotesCount: number
  // Rules the user can still act on: left out for want of a macOS version, included for all versions, or needing a value.
  warningRuleCount: number
  cannotGenerateCount: number
  // Checks that are about no single rule.
  generalChecks: readonly GenerateCheck[]
  notesFilter: NotesFilter
  onSetNotesFilter: (filter: NotesFilter) => void
  // The chosen platforms; the Platform filter is shown only when there is more than one.
  platformChoices: readonly { platformId: string; label: string }[]
  platformFilter: PlatformFilter
  onSetPlatformFilter: (filter: PlatformFilter) => void
}

const NOTES_FILTER_CHOICES: readonly { value: NotesFilter; label: string }[] = [
  { value: 'all', label: 'All rules' },
  { value: 'notes', label: 'With notes' },
  { value: 'warnings', label: 'With warnings' },
  { value: 'not-in-download', label: 'Not in download' },
]

// A summary line that selects its matching "Which rules to show" filter, styled like the side panel's legend filter line.
function FilterLineButton({ testId, onClick, children }: { testId: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="-mx-1 flex w-[calc(100%+0.5rem)] cursor-pointer items-center gap-2 rounded-sm px-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      {children}
    </button>
  )
}

// Nothing the checks find ever blocks the download; the per-rule detail lives on the rule rows.
export function ChecksStatusLine(props: ChecksStatusLineProps) {
  const { pending, rulesNeedingValueCount, rulesWithNotesCount, warningRuleCount, cannotGenerateCount, generalChecks, notesFilter, onSetNotesFilter } = props
  const { platformChoices, platformFilter, onSetPlatformFilter } = props
  const platformSelectId = useId()
  const counts = [
    rulesNeedingValueCount > 0 ? pluralize(rulesNeedingValueCount, 'rule needs a value', 'rules need a value') : null,
  ].filter((part) => part !== null)

  return (
    <div data-testid="checks-status" className="space-y-2">
      {pending ? (
        <LoadingIndicator layout="inline" label="Running checks…" />
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success-foreground" />
          <span className="font-medium text-foreground">No problems that block the download</span>
        </p>
      )}
      {warningRuleCount > 0 && (
        <FilterLineButton testId="rules-with-warnings" onClick={() => onSetNotesFilter('warnings')}>
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning-foreground" />
          <span className="text-foreground">{pluralize(warningRuleCount, 'rule has a warning', 'rules have warnings')}</span>
        </FilterLineButton>
      )}
      {cannotGenerateCount > 0 && (
        <p data-testid="cannot-generate-warning" className="flex items-center gap-2 text-sm">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning-foreground" />
          <span className="text-foreground">{pluralize(cannotGenerateCount, "rule can't be generated", "rules can't be generated")}</span>
        </p>
      )}
      {rulesWithNotesCount > 0 && (
        <FilterLineButton testId="rules-with-notes" onClick={() => onSetNotesFilter('notes')}>
          <StickyNote aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span className="text-foreground">{pluralize(rulesWithNotesCount, 'rule has notes', 'rules have notes')}</span>
        </FilterLineButton>
      )}
      {counts.length > 0 && <p className="text-sm text-muted-foreground">{counts.join(' · ')}</p>}
      {generalChecks.map((check) => (
        <p key={check.id} className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{check.message}</span>
        </p>
      ))}
      <RadioGroup
        aria-label="Which rules to show"
        value={notesFilter}
        onValueChange={(value) => onSetNotesFilter(value as NotesFilter)}
        className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-panel p-1"
      >
        {NOTES_FILTER_CHOICES.map((choice) => (
          <Radio.Root
            key={choice.value}
            value={choice.value}
            className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus-ring data-checked:bg-primary data-checked:text-primary-foreground data-checked:hover:bg-primary"
          >
            {choice.label}
          </Radio.Root>
        ))}
      </RadioGroup>
      {platformChoices.length > 1 && (
        <div className="flex items-center gap-2">
          <label htmlFor={platformSelectId} className="text-xs font-medium text-muted-foreground">
            Platform
          </label>
          <NativeSelect
            id={platformSelectId}
            data-testid="platform-filter"
            value={platformFilter}
            onChange={(event) => onSetPlatformFilter(event.target.value as PlatformFilter)}
            className="min-w-0 flex-1"
          >
            <option value="all">All</option>
            {platformChoices.map((choice) => (
              <option key={choice.platformId} value={choice.platformId}>
                {choice.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
    </div>
  )
}
