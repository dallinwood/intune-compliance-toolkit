// The release and custom-change checks the Generate review runs on the rules it loaded.
import { loadCustomChangeStatus } from '../../data/customChanges'
import { fetchHistoryIndex } from '../../data/history'
import type { FetchedRule } from '../../hooks/useFetchedRules'
import type { ManifestSource, Rule } from '../../types/library'
import { newestReleaseChange, type CustomChangeResult, type GenerateCheckInput } from '../generateChecks'
import type { HistoryIndex } from '../historyIndex'
import type { OverlayApplication } from '../overlays'
import { termLabel, type VocabularyIndex } from '../vocabulary'

export interface ReleaseCheckInput {
  rules: Rule[]
  // Custom changes written for a release other than the rule's current one.
  staleApplications: { rule: Rule; application: OverlayApplication }[]
}

export type ReleaseChecksResult = Pick<GenerateCheckInput, 'customChanges' | 'newestReleaseChanges' | 'historyUnavailableSourceLabels'>

export function releaseCheckInputOf(fetchedRules: readonly FetchedRule[]): ReleaseCheckInput {
  return {
    rules: fetchedRules.map(({ rule }) => rule),
    staleApplications: fetchedRules.flatMap(({ rule, overlaid }) =>
      overlaid.applied.filter((application) => application.stale).map((application) => ({ rule, application })),
    ),
  }
}

// Keeps only what concerns the given rules, so a rule switched off in the review drops out of the
// checks without loading them again.
export function releaseChecksFor(result: ReleaseChecksResult, ruleIds: ReadonlySet<string>): ReleaseChecksResult {
  return {
    customChanges: result.customChanges.filter((entry) => ruleIds.has(entry.ruleId)),
    newestReleaseChanges: result.newestReleaseChanges.filter((entry) => ruleIds.has(entry.ruleId)),
    historyUnavailableSourceLabels: result.historyUnavailableSourceLabels,
  }
}

// Never rejects: a failed history or comparison load becomes a check result,
// so it can neither fail the review nor block the download.
export async function loadReleaseChecks(
  input: ReleaseCheckInput,
  sources: ManifestSource[],
  vocabularyIndex: VocabularyIndex,
): Promise<ReleaseChecksResult> {
  const sourceNamesWithHistory = [...new Set(input.rules.map((rule) => rule.source.name))].filter(
    (sourceName) => (sources.find((source) => source.name === sourceName)?.releases.length ?? 0) >= 2,
  )

  const [historySettlements, comparisonSettlements] = await Promise.all([
    Promise.allSettled(sourceNamesWithHistory.map((sourceName) => fetchHistoryIndex(sourceName))),
    Promise.allSettled(
      input.staleApplications.map(({ rule, application }) => loadCustomChangeStatus(rule, application, vocabularyIndex)),
    ),
  ])

  const historyUnavailableSourceLabels: string[] = []
  const historyBySource = new Map<string, HistoryIndex>()
  historySettlements.forEach((settlement, position) => {
    const sourceName = sourceNamesWithHistory[position]
    if (settlement.status === 'fulfilled') historyBySource.set(sourceName, settlement.value)
    else historyUnavailableSourceLabels.push(termLabel(vocabularyIndex, 'sources', sourceName))
  })

  const newestReleaseChanges: GenerateCheckInput['newestReleaseChanges'][number][] = []
  for (const rule of input.rules) {
    const history = historyBySource.get(rule.source.name)
    if (history === undefined) continue
    // The history index is keyed by the full rule id, the same as rule.id.
    const change = newestReleaseChange(history, rule.id)
    if (change !== null) newestReleaseChanges.push({ ruleId: rule.id, title: rule.title, change })
  }

  const customChanges: ReleaseChecksResult['customChanges'] = input.staleApplications.map(({ rule, application }, position) => {
    const settlement = comparisonSettlements[position]
    const result: CustomChangeResult =
      settlement.status === 'fulfilled'
        ? { kind: 'compared', status: settlement.value.status, releaseLabel: settlement.value.releaseLabel }
        : { kind: 'unknown', release: application.release }
    return { ruleId: rule.id, title: rule.title, result }
  })

  return { customChanges, newestReleaseChanges, historyUnavailableSourceLabels: historyUnavailableSourceLabels.sort() }
}
