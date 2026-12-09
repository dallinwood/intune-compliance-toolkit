import { groupBreakdownRowsByFramework } from '../../logic/generate/breakdownRows'
import type { CoverageBreakdown } from '../../logic/generate/scope'

export interface ScopeSummaryPanelProps {
  total: number
  platformLabel: string
  breakdown: CoverageBreakdown
  followRelated: boolean
  isSelectedMode: boolean
  frameworkLabel: (framework: string) => string
  benchmarkLabel: (benchmark: string) => string
}

interface SummaryLineProps {
  label: string
  value: string
  valueTestId?: string
  isIndented?: boolean
}

function SummaryLine({ label, value, valueTestId, isIndented = false }: SummaryLineProps) {
  return (
    <div className={`flex items-baseline justify-between gap-3 text-sm ${isIndented ? 'pl-3' : ''}`}>
      <span className="min-w-0 text-foreground">{label}</span>
      <span data-testid={valueTestId} className="shrink-0 font-semibold text-foreground">
        {value}
      </span>
    </div>
  )
}

function SubHeading({ children }: { children: string }) {
  return <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{children}</h4>
}

export function ScopeSummaryPanel({ total, platformLabel, breakdown, followRelated, isSelectedMode, frameworkLabel, benchmarkLabel }: ScopeSummaryPanelProps) {
  const frameworkSections = groupBreakdownRowsByFramework(breakdown.byGroup.filter((group) => group.count > 0))
  const hasFrameworkRows = frameworkSections.length > 0 || breakdown.linkedByGroup.length > 0
  return (
    <aside aria-label="Scope summary" data-testid="scope-summary" className="space-y-4 rounded-lg border border-border bg-panel p-4">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Will be loaded</h3>
        <p data-testid="scope-total" className="text-4xl font-bold text-foreground">
          {total}
        </p>
        <p className="text-sm text-muted-foreground">automated {platformLabel === '' ? '' : `${platformLabel} `}rules</p>
      </div>

      {hasFrameworkRows && (
        <div className="space-y-1.5 border-t border-border pt-3">
          <SubHeading>By framework</SubHeading>
          {frameworkSections.map((section) => {
            const [onlyRow] = section.rows
            if (section.rows.length === 1 && onlyRow.benchmark === null) {
              return <SummaryLine key={section.framework} label={frameworkLabel(section.framework)} value={String(onlyRow.count)} valueTestId="framework-row-value" />
            }
            return (
              <div key={section.framework} className="space-y-1">
                <p className="text-sm font-medium text-foreground">{frameworkLabel(section.framework)}</p>
                {section.rows.map((row) => (
                  <SummaryLine key={row.groupKey} isIndented label={row.benchmark === null ? 'Whole framework' : benchmarkLabel(row.benchmark)} value={String(row.count)} valueTestId="framework-row-value" />
                ))}
              </div>
            )
          })}
          {breakdown.linkedByGroup.map((group) => (
            <SummaryLine key={`linked:${group.groupKey}`} label={`${frameworkLabel(group.groupKey)} (linked)`} value={String(group.count)} valueTestId="framework-row-value" />
          ))}
          {breakdown.overlap > 0 && (
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-border pt-2 text-sm text-warning-foreground">
              <span className="min-w-0">
                Overlap
                <span className="block text-xs opacity-80">Rules shared by multiple frameworks or benchmarks</span>
              </span>
              <span data-testid="overlap-row-value" className="shrink-0 font-semibold">{`−${breakdown.overlap}`}</span>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5 border-t border-border pt-3">
        <SubHeading>How they were found</SubHeading>
        <SummaryLine label={isSelectedMode ? 'Your selected rules' : 'Map straight to a chosen control'} value={String(breakdown.direct)} />
        <SummaryLine label="Through a linked framework" value={String(breakdown.linked)} />
        {followRelated && <SummaryLine label="Of which related" value={String(breakdown.related)} />}
      </div>

      {breakdown.automatableControls > 0 && (
        <p className="border-t border-border pt-3 text-sm text-foreground">{`Covers ${breakdown.automatableControls} controls through automated rules`}</p>
      )}
      <p className="text-xs text-muted-foreground">You can untick linked frameworks or single rules on the review step.</p>
    </aside>
  )
}
