import { useId, useState } from 'react'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import { pluralize } from '../../lib/format'
import type { GenerateCheck } from '../../logic/generateChecks'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure-chevron'
import { GenerateChecksPanel } from '../generate/GenerateChecksPanel'

export interface ChecksStatusLineProps {
  checks: GenerateCheck[]
  pending: boolean
  // Undefined when the run has no values step to go back to.
  onSetValues: (() => void) | undefined
}

// The release, custom-change and organisation-value checks folded into one line. Only warnings
// count as problems; notes sit behind their own disclosure.
export function ChecksStatusLine({ checks, pending, onSetValues }: ChecksStatusLineProps) {
  const [isOpen, setIsOpen] = useState(false)
  const panelId = useId()
  const warningCount = checks.filter((check) => check.severity !== 'info').length
  const noteCount = checks.length - warningCount
  const needsValues = checks.some((check) => check.id === 'organization-value')

  if (checks.length === 0) {
    return (
      <p data-testid="checks-status" className="flex items-center gap-2 text-sm text-muted-foreground">
        {pending ? (
          'Running checks...'
        ) : (
          <>
            <CircleCheck aria-hidden="true" className="size-4 text-success-foreground" />
            <span className="font-medium text-foreground">No problems found</span>
          </>
        )}
      </p>
    )
  }

  return (
    <div data-testid="checks-status" className="space-y-2">
      {warningCount === 0 && (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 text-success-foreground" />
          <span className="font-medium text-foreground">No problems found</span>
        </p>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen(!isOpen)}
        className="h-auto w-full justify-start px-1 py-1 whitespace-normal"
      >
        <DisclosureChevron isOpen={isOpen} />
        {warningCount > 0 && <TriangleAlert aria-hidden="true" className="text-warning-foreground" />}
        <span className="text-left">
          {warningCount > 0 ? `${pluralize(warningCount, 'check needs', 'checks need')} a look` : pluralize(noteCount, 'note', 'notes')}
        </span>
      </Button>
      {needsValues && onSetValues !== undefined && (
        <Button type="button" variant="outline" size="xs" onClick={onSetValues}>
          Set values
        </Button>
      )}
      {pending && <p className="text-xs text-muted-foreground">Running checks...</p>}
      <div id={panelId} hidden={!isOpen}>
        {isOpen && <GenerateChecksPanel checks={checks} pending={false} />}
      </div>
    </div>
  )
}
