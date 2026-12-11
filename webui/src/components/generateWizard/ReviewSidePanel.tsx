import { useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { pluralize } from '../../lib/format'
import { PACKAGE_LIMIT_WARNING } from '../../logic/generate/windowsRemediation'
import { REMEDIATION_PACKAGE_LIMIT } from '../../logic/generate/remediationPackages'
import { cn } from '@/lib/utils'
import { GENERATE_OUTPUT_LABELS, type GenerateOutput } from '../../logic/generate/platforms'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure-chevron'
import type { PlatformResourceBreakdown } from '../../logic/generate/downloadPlan'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { LoadingIndicator, type LoadProgress } from './LoadingIndicator'

const OUTPUT_FILE_DESCRIPTIONS: Record<GenerateOutput, { letter: string; files: string }> = {
  compliance: { letter: 'C', files: 'Discovery script + rules JSON for each policy' },
  configuration: { letter: 'P', files: 'Configuration profiles to upload' },
  remediation: { letter: 'R', files: 'Detection + remediation script per package' },
}

export interface ReviewTotals {
  total: number
  fromYourFrameworks: number
  fromLinkedFrameworks: number
  removed: number
  // Listed rules the download does not contain because they cannot be generated or have no macOS version.
  leftOut: number
  frameworkCount: number
}

export interface ReviewSidePanelProps {
  totals: ReviewTotals
  // Set while the rules are still loading; null once they have.
  loadProgress: LoadProgress | null
  yourFrameworksLabel: string
  // Why listed rules are not in the download, shown on hover; the legend line also filters the listed rules to them.
  notInDownloadReasons: string
  onShowNotInDownload: () => void
  outputCounts: readonly { output: GenerateOutput; count: number }[]
  // How many remediation packages the download creates; null when remediation is not chosen or rules are still loading.
  remediationPackageCount: number | null
  // Per chosen platform, the resources the download builds; null while rules are still loading.
  resourceBreakdown: readonly PlatformResourceBreakdown[] | null
  // The control for opening the coverage summary; renders nothing when no control is covered.
  coverageSummary: ReactNode
  showsMacosComplianceGuide: boolean
  checksLine: ReactNode
  download: { disabled: boolean; onClick: () => void }
  // Why the download is disabled once the rules have loaded; null while there is something to download.
  nothingToDownloadReason: string | null
  notes: readonly ReactNode[]
}

const RESOURCE_NOUNS: Record<GenerateOutput, { singular: string; plural: string }> = {
  compliance: { singular: 'compliance policy', plural: 'compliance policies' },
  configuration: { singular: 'configuration profile', plural: 'configuration profiles' },
  remediation: { singular: 'remediation package', plural: 'remediation packages' },
}

function ResourceBreakdown({ breakdown }: { breakdown: readonly PlatformResourceBreakdown[] }) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className="border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((wasOpen) => !wasOpen)}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-sm text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <DisclosureChevron isOpen={isOpen} />
        Resources by platform
      </button>
      {isOpen && (
        <ul className="mt-2 space-y-2">
          {breakdown.map((platform) => (
            <li key={platform.platformId} data-testid="resource-breakdown-platform" className="text-sm">
              <span className="font-medium text-foreground">{platform.label}</span>
              {platform.items.length === 0 ? (
                <span className="block text-xs text-muted-foreground">Nothing to build for the chosen outputs</span>
              ) : (
                <ul className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                  {platform.items.map(({ output, count }) => (
                    <li key={output}>{`${count} ${count === 1 ? RESOURCE_NOUNS[output].singular : RESOURCE_NOUNS[output].plural}`}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MacosComplianceGuide() {
  return (
    <details className="rounded-md bg-muted p-2 text-xs text-foreground/80">
      <summary className="cursor-pointer rounded-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
        How to deploy in Intune
      </summary>
      <p className="mt-2">
        For each bundle, add its <span className="font-mono">-discovery.sh</span> under Endpoint security &gt; Device compliance &gt;
        Scripts (macOS) with "Run this script using the logged on credentials" set to No, because the checks assume root. Then
        create a custom compliance policy that uses that script and the matching <span className="font-mono">-rules.json</span>.
      </p>
      <p className="mt-1">
        A rule reports compliant without running its check on a macOS version it does not list, including versions older than this
        library covers, so pair these policies with Intune's minimum OS version compliance setting.
      </p>
    </details>
  )
}

function LegendLineContent({ colourClass, label, count }: { colourClass: string; label: string; count: number }) {
  return (
    <>
      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${colourClass}`} />
      <span className="min-w-0 flex-1 text-left text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{count}</span>
    </>
  )
}

function LegendLine(props: { colourClass: string; label: string; count: number }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <LegendLineContent {...props} />
    </div>
  )
}

function LegendFilterLine({ tooltip, onClick, ...line }: { colourClass: string; label: string; count: number; tooltip: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" onClick={onClick} />}
        className="-mx-1 flex w-[calc(100%+0.5rem)] cursor-pointer items-center gap-2 rounded-sm px-1 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <LegendLineContent {...line} />
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}

export function ReviewSidePanel(props: ReviewSidePanelProps) {
  const { totals, loadProgress, yourFrameworksLabel, outputCounts, coverageSummary, showsMacosComplianceGuide, checksLine, download, nothingToDownloadReason, notes } = props
  const barTotal = Math.max(totals.fromYourFrameworks + totals.fromLinkedFrameworks + totals.removed + totals.leftOut, 1)
  const segments = [
    { colourClass: 'bg-primary', count: totals.fromYourFrameworks },
    { colourClass: 'bg-chart-2', count: totals.fromLinkedFrameworks },
    { colourClass: 'bg-muted-foreground/30', count: totals.removed },
    { colourClass: 'bg-warning-foreground/40', count: totals.leftOut },
  ]
  return (
    <aside aria-label="Download summary" className="space-y-4 rounded-lg border border-border bg-panel p-4">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Ready to generate</h3>
        <p data-testid="review-total" className="text-4xl font-bold text-foreground">
          {totals.total}
        </p>
        {loadProgress !== null ? (
          <div data-testid="review-loading" className="pt-1">
            <LoadingIndicator layout="inline" label="Loading rules…" progress={loadProgress} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{`rules across ${pluralize(totals.frameworkCount, 'framework', 'frameworks')}`}</p>
        )}
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {segments.map((segment) => (
          <div key={segment.colourClass} className={segment.colourClass} style={{ width: `${(segment.count / barTotal) * 100}%` }} />
        ))}
      </div>
      <div className="space-y-1.5">
        <LegendLine colourClass="bg-primary" label={yourFrameworksLabel} count={totals.fromYourFrameworks} />
        <LegendLine colourClass="bg-chart-2" label="Linked frameworks" count={totals.fromLinkedFrameworks} />
        <LegendLine colourClass="bg-muted-foreground/30" label="Removed" count={totals.removed} />
        {totals.leftOut > 0 ? (
          <LegendFilterLine
            colourClass="bg-warning-foreground/40"
            label="Not in the download"
            count={totals.leftOut}
            tooltip={props.notInDownloadReasons}
            onClick={props.onShowNotInDownload}
          />
        ) : (
          <LegendLine colourClass="bg-warning-foreground/40" label="Not in the download" count={0} />
        )}
      </div>
      <ul className="space-y-2 border-t border-border pt-3">
        {outputCounts.map(({ output, count }) => (
          <li key={output} className="flex items-start gap-2">
            <span aria-hidden="true" className="grid size-5 shrink-0 place-content-center rounded-sm bg-primary/10 text-[0.6875rem] font-bold text-primary">
              {OUTPUT_FILE_DESCRIPTIONS[output].letter}
            </span>
            <span className="min-w-0 flex-1 text-sm text-foreground">
              {GENERATE_OUTPUT_LABELS[output]}
              <span className="block text-xs text-muted-foreground">{OUTPUT_FILE_DESCRIPTIONS[output].files}</span>
              {output === 'remediation' && props.remediationPackageCount !== null && (
                <span
                  data-testid="remediation-package-count"
                  className={cn('mt-1 block text-xs', props.remediationPackageCount > REMEDIATION_PACKAGE_LIMIT ? 'font-medium text-warning-foreground' : 'text-muted-foreground')}
                >
                  {PACKAGE_LIMIT_WARNING} {`This creates ${pluralize(props.remediationPackageCount, 'package', 'packages')}.`}
                </span>
              )}
            </span>
            <span className="text-sm font-semibold text-foreground">{count}</span>
          </li>
        ))}
      </ul>
      {props.resourceBreakdown !== null && <ResourceBreakdown breakdown={props.resourceBreakdown} />}
      {coverageSummary}
      {showsMacosComplianceGuide && <MacosComplianceGuide />}
      <div className="border-t border-border pt-3">{checksLine}</div>
      {/* Below lg the footer carries the download button, so it stays on screen. */}
      <Button size="lg" className="hidden w-full lg:inline-flex" disabled={download.disabled} onClick={download.onClick}>
        <Download aria-hidden="true" />
        Download (.zip)
      </Button>
      {nothingToDownloadReason !== null && (
        <p data-testid="nothing-to-download" className="text-sm text-muted-foreground">
          {nothingToDownloadReason}
        </p>
      )}
      {notes.length > 0 && (
        <ul className="space-y-2 text-xs text-muted-foreground">
          {notes.map((note, position) => (
            <li key={position} className="rounded-md bg-muted p-2">
              {note}
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
