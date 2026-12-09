import { useState } from 'react'
import { Search } from 'lucide-react'
import { pluralize } from '../../lib/format'
import { filterCoverageGroups, type CoverageGroup } from '../../logic/generate/coverageSummary'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export interface CoverageSummarySheetProps {
  groups: readonly CoverageGroup[]
}

// A right-hand sheet (full width on narrow screens) listing the framework controls the download's rules provide evidence for.
export function CoverageSummarySheet({ groups }: CoverageSummarySheetProps) {
  const [search, setSearch] = useState('')
  const controlCount = groups.reduce((total, group) => total + group.controls.length, 0)
  if (controlCount === 0) return null
  const visibleGroups = filterCoverageGroups(groups, search)
  return (
    <Dialog onOpenChange={() => setSearch('')}>
      <DialogTrigger
        render={
          <Button type="button" variant="outline" size="sm" className="w-full">
            {`Coverage summary · ${pluralize(controlCount, 'control', 'controls')}`}
          </Button>
        }
      />
      <DialogContent
        aria-label="Framework controls covered"
        className="top-0 right-0 left-auto h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 rounded-none sm:max-w-md sm:rounded-l-lg"
      >
        <DialogHeader>
          <DialogTitle>Framework controls covered</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 border-b border-border px-4 py-3">
          <DialogDescription>
            Controls from your chosen frameworks that the rules in this download provide evidence for. Listed in manual-attestation.md.
          </DialogDescription>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search controls" placeholder="Search controls" value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" />
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
          {visibleGroups.length === 0 && <p className="text-sm text-muted-foreground">No controls match.</p>}
          {visibleGroups.map((group) => (
            <section key={group.sourceName} aria-label={group.label} className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{group.label}</h3>
              <ul className="space-y-2 text-sm">
                {group.controls.map((control) => (
                  <li key={control.controlId} data-testid="coverage-control" className="break-words">
                    <span className="font-mono text-xs break-all">{control.controlId}</span> - {control.title}
                    <span className="block text-xs text-muted-foreground">Covered by {control.coveredByRuleIds.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
