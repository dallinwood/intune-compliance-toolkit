import type { ScopeCounts } from '../../logic/generate/scope'

export interface ScopeSummaryPanelProps {
  counts: ScopeCounts
  followRelated: boolean
  chips: readonly string[]
  directLabel: string
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </div>
  )
}

export function ScopeSummaryPanel({ counts, followRelated, chips, directLabel }: ScopeSummaryPanelProps) {
  return (
    <aside aria-label="Scope summary" data-testid="scope-summary" className="space-y-3 rounded-lg border border-border bg-panel p-4">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">So far</h3>
      <div>
        <p data-testid="scope-total" className="text-4xl font-bold text-foreground">
          {counts.total}
        </p>
        <p className="text-sm text-muted-foreground">about {counts.total} automatable rules will be loaded</p>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <span key={chip} className="rounded-sm bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
              {chip}
            </span>
          ))}
        </div>
      )}
      <div className="space-y-1.5 border-t border-border pt-3">
        <SummaryLine label={directLabel} value={String(counts.primary)} />
        <SummaryLine label="From linked frameworks" value={`+${counts.linked}`} />
        {followRelated && <SummaryLine label="Of which found through related rules" value={String(counts.related)} />}
        <SummaryLine label="Controls covered through automated rules" value={String(counts.automatableControls)} />
      </div>
      <p className="text-xs text-muted-foreground">You will be able to remove linked frameworks or single rules on the next step.</p>
    </aside>
  )
}
