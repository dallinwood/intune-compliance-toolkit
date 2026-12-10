import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { RULE_TABLE_ID } from '../rules/ruleTableId'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SelectionToolbar } from '../selection/SelectionToolbar'
import { StaleSelectionsNotice } from '../selection/StaleSelectionsNotice'
import { useDeferredFilters } from '../../hooks/useDeferredFilters'
import { useOlderReleaseRows } from '../../hooks/useOlderReleaseRows'
import type { MappedRule, MappingFileInfo } from '../../logic/mappingIndex'
import { frameworkPairs as findFrameworkPairs } from '../../logic/frameworkPairs'
import { resolveBrowsedRelease, resolveFrameworkPage } from '../../logic/frameworkTabs'
import { linkedFrameworksByRule } from '../../logic/linkedFrameworks'
import { knownFacetValues, matchesFilters } from '../../logic/ruleFilters'
import { partitionSelectionsByLibrary } from '../../logic/selectionEntry'
import type { VocabularyIndex } from '../../logic/vocabulary'
import { replaceFrameworkTab, replaceUnknownFramework, replaceUnknownRelease, replaceView, useFilterStore } from '../../state/filterStore'
import { ALL_FRAMEWORKS, DEFAULT_VIEW_ID } from '../../state/urlState'
import { resolveView } from '../../views/viewRegistry'
import { MappingsContext } from '../../state/mappingsContext'
import { useSelectionStore } from '../../state/selectionStore'
import { VocabularyContext } from '../../state/vocabularyContext'
import type { ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { AttributionFooter } from './AttributionFooter'
import { CommandPalette } from './CommandPalette'
import { SettingsPanel } from './SettingsPanel'
import { ViewTabs } from './ViewTabs'
import { WarningsNotice } from './WarningsNotice'
import { formatCount, pluralize } from '../../lib/format'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function SkipToRulesLink() {
  function focusRuleTable(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    document.getElementById(RULE_TABLE_ID)?.focus()
  }
  return (
    <a
      href={`#${RULE_TABLE_ID}`}
      onClick={focusRuleTable}
      className="sr-only rounded-md bg-background px-3 py-2 text-sm text-link underline focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:ring-2 focus:ring-focus-ring focus:outline-none"
    >
      Skip to rules
    </a>
  )
}

export function AppShell({
  rows,
  sources,
  coveredVersions,
  vocabularyIndex,
  vocabularyWarnings,
  overlayWarnings,
  mappingsByRule,
  mappingFiles,
  mappingWarnings,
  platformWarnings,
}: {
  rows: RuleRow[]
  sources: ManifestSource[]
  coveredVersions: Record<string, string[]>
  vocabularyIndex: VocabularyIndex
  vocabularyWarnings: string[]
  overlayWarnings: string[]
  mappingsByRule: ReadonlyMap<string, MappedRule[]>
  mappingFiles: ReadonlyMap<string, MappingFileInfo>
  mappingWarnings: string[]
  platformWarnings: string[]
}) {
  const viewId = useFilterStore((state) => state.view)
  const activeView = resolveView(viewId)
  const isFrameworksView = activeView.id === DEFAULT_VIEW_ID
  const framework = useFilterStore((state) => state.framework)
  const frameworkTab = useFilterStore((state) => state.frameworkTab)
  const pairs = useMemo(() => findFrameworkPairs(rows, mappingsByRule), [rows, mappingsByRule])
  const frameworkPage = isFrameworksView ? resolveFrameworkPage(framework, frameworkTab, sources, pairs) : null
  const shownTab = frameworkPage === null ? null : frameworkPage.tab
  const isRulesTab = shownTab === 'rules'
  // The Rules and Releases sub-tabs both have a filter sidebar.
  const hasFilterSidebar = isRulesTab || shownTab === 'releases'
  // The rules of the framework whose page is open; null lists every rule.
  const scopedSource = frameworkPage === null || frameworkPage.source === ALL_FRAMEWORKS ? null : frameworkPage.source
  const scopedSourceName = scopedSource?.name ?? null
  const releaseTag = useFilterStore((state) => state.release)
  const browsedRelease = resolveBrowsedRelease(frameworkPage, releaseTag)
  const olderRelease = useOlderReleaseRows(browsedRelease === null ? null : scopedSource, browsedRelease)
  const olderReleaseRows = olderRelease?.status === 'ready' ? olderRelease.rows : null
  // A view id from a shared URL that no view has is replaced, which also
  // removes it from the URL.
  useEffect(() => {
    if (viewId !== activeView.id) replaceView(activeView.id)
  }, [viewId, activeView.id])
  // So is a missing or disallowed sub-tab, which also makes a later sub-tab
  // change a history entry (a change from no tab is not one).
  const resolvedTab = frameworkPage?.tab ?? null
  useEffect(() => {
    if (resolvedTab !== null && frameworkTab !== resolvedTab) replaceFrameworkTab(resolvedTab)
  }, [resolvedTab, frameworkTab])
  // A framework no library source has shows the card grid, so the address says that too.
  useEffect(() => {
    if (isFrameworksView && framework !== null && frameworkPage === null) replaceUnknownFramework()
  }, [isFrameworksView, framework, frameworkPage])
  // An unknown tag, the current release's own tag, or a release on a page
  // that does not browse one all show the current release, and the address says so.
  useEffect(() => {
    if (releaseTag !== null && browsedRelease === null) replaceUnknownRelease()
  }, [releaseTag, browsedRelease])
  const [filtersOpen, setFiltersOpen] = useState(false)
  // The table and the count render from deferred filters so a click or
  // keystroke updates its own control at once while the 1,493-row table
  // catches up in the background.
  const { filters: deferredFilters, isStale } = useDeferredFilters()
  const retainKnownValues = useFilterStore((state) => state.retainKnownValues)
  const linkedFrameworks = useMemo(() => linkedFrameworksByRule(rows, mappingsByRule, vocabularyIndex), [rows, mappingsByRule, vocabularyIndex])
  // Filter values restored from a shared URL that this library has no option
  // for are dropped, which also removes them from the URL. An older release
  // being browsed has options of its own, so they wait until its rows arrive.
  const isOlderReleasePending = olderRelease !== null && olderReleaseRows === null
  useEffect(() => {
    if (isOlderReleasePending) return
    const knownRows = olderReleaseRows === null ? rows : [...rows, ...olderReleaseRows]
    retainKnownValues(knownFacetValues(knownRows, vocabularyIndex, linkedFrameworks))
  }, [rows, olderReleaseRows, isOlderReleasePending, vocabularyIndex, linkedFrameworks, retainKnownValues])
  // On a framework page the page is the scope, so the store's source filter
  // is ignored there rather than cleared. An older release has no rows until
  // they arrive.
  const scopedRows = useMemo(() => {
    if (olderRelease !== null) return olderReleaseRows ?? []
    return scopedSourceName === null ? rows : rows.filter((row) => row.sourceName === scopedSourceName)
  }, [rows, scopedSourceName, olderRelease, olderReleaseRows])
  const filteredRows = useMemo(() => {
    const scopedFilters = scopedSourceName === null ? deferredFilters : { ...deferredFilters, sources: new Set<string>() }
    return scopedRows.filter((row) => matchesFilters(row, scopedFilters, vocabularyIndex, undefined, linkedFrameworks))
  }, [scopedRows, scopedSourceName, deferredFilters, vocabularyIndex, linkedFrameworks])
  const selections = useSelectionStore((store) => store.selections)
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.ref.id, row])), [rows])
  const ruleMappings = useMemo(
    () => ({ byRule: mappingsByRule, mappingFiles, rowsById, frameworkPairs: pairs, linkedFrameworks }),
    [mappingsByRule, mappingFiles, rowsById, pairs, linkedFrameworks],
  )
  // Memoized so views reading the selection only recompute when the
  // selection itself changes.
  const { known: knownSelections, unknownIds } = useMemo(
    () => partitionSelectionsByLibrary(selections, rowsById),
    [selections, rowsById],
  )

  return (
    <VocabularyContext value={vocabularyIndex}>
      <MappingsContext value={ruleMappings}>
        <TooltipProvider>
          <div className="flex h-screen flex-col">
            {isRulesTab && <SkipToRulesLink />}
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                {hasFilterSidebar && (
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((value) => !value)}
                    aria-expanded={filtersOpen}
                    aria-controls="filter-sidebar"
                    className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'md:hidden')}
                  >
                    Filters
                  </button>
                )}
                <h1 className="text-lg font-semibold text-foreground">Intune Compliance Toolkit</h1>
              </div>
              {isFrameworksView && (
                <div className="flex flex-wrap items-center gap-4">
                  {isRulesTab && (olderRelease === null || olderRelease.status === 'ready') && (
                    <span className="text-sm text-muted-foreground">
                      {formatCount(filteredRows.length)} of {pluralize(scopedRows.length, 'rule', 'rules')}
                    </span>
                  )}
                  <SelectionToolbar selectedCount={knownSelections.length} />
                </div>
              )}
              <div className="flex items-center gap-2">
                <CommandPalette rows={rows} sources={sources} />
                <SettingsPanel rows={rows} sources={sources} />
              </div>
            </header>
            <ViewTabs activeViewId={activeView.id} />
            <WarningsNotice label="Display name problems" summary="Some display names could not be used:" warnings={vocabularyWarnings} />
            <WarningsNotice label="Custom content problems" summary="Some custom content could not be used:" warnings={overlayWarnings} />
            <WarningsNotice label="Mapping problems" summary="Some rule mappings could not be used:" warnings={mappingWarnings} />
            <WarningsNotice label="Generate platform problems" summary="The Generate platforms could not be used:" warnings={platformWarnings} />
            <StaleSelectionsNotice unknownIds={unknownIds} />
            {activeView.render({
              rows,
              filteredRows,
              isStale,
              search: deferredFilters.search,
              sources,
              frameworkPage,
              olderRelease,
              coveredVersions,
              filtersOpen,
              enabledSelections: knownSelections,
            })}
            <AttributionFooter sources={sources} />
          </div>
        </TooltipProvider>
      </MappingsContext>
    </VocabularyContext>
  )
}
