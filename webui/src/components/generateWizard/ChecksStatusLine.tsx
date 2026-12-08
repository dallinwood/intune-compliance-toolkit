import { useId, useState } from 'react'
import { TriangleAlert, CircleCheck } from 'lucide-react'
import { pluralize } from '../../lib/format'
import { hasBlockingCheck, type GenerateCheck } from '../../logic/generateChecks'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure-chevron'
import { GenerateChecksPanel } from '../generate/GenerateChecksPanel'

// The release and custom-change checks folded into one line that opens only when something needs attention.
export function ChecksStatusLine({ checks, pending }: { checks: GenerateCheck[]; pending: boolean }) {
  const isBlocking = hasBlockingCheck(checks)
  const [isOpen, setIsOpen] = useState(isBlocking)
  const panelId = useId()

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
        <TriangleAlert aria-hidden="true" className={isBlocking ? 'text-destructive' : 'text-warning-foreground'} />
        <span className="text-left">{`${pluralize(checks.length, 'check needs', 'checks need')} a look`}</span>
      </Button>
      {pending && <p className="text-xs text-muted-foreground">Running checks...</p>}
      <div id={panelId} hidden={!isOpen}>
        {isOpen && <GenerateChecksPanel checks={checks} pending={false} />}
      </div>
    </div>
  )
}
