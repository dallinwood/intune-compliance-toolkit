// The framework controls a download's rules provide evidence for, grouped for the review step's coverage sheet.

import { compareText } from '../catalogIndex'
import type { ManualAttestationEntry } from '../chunking'
import { upstreamRuleId } from '../ruleDisplay'

export interface CoverageControl {
  controlId: string
  title: string
  coveredByRuleIds: string[]
}

export interface CoverageGroup {
  sourceName: string
  label: string
  controls: CoverageControl[]
}

export function groupCoverageControls(
  entries: readonly ManualAttestationEntry[],
  sources: readonly { name: string; display_name: string }[],
): CoverageGroup[] {
  const labelBySource = new Map(sources.map((source) => [source.name, source.display_name]))
  const groupBySource = new Map<string, CoverageGroup>()
  for (const entry of entries) {
    const sourceName = entry.id.slice(0, entry.id.indexOf('.'))
    const group = groupBySource.get(sourceName) ?? { sourceName, label: labelBySource.get(sourceName) ?? sourceName, controls: [] }
    group.controls.push({ controlId: upstreamRuleId(entry.id), title: entry.title, coveredByRuleIds: entry.automatedSupportRuleIds.map(upstreamRuleId) })
    groupBySource.set(sourceName, group)
  }
  return [...groupBySource.values()]
    .map((group) => ({ ...group, controls: [...group.controls].sort((left, right) => compareText(left.controlId, right.controlId)) }))
    .sort((left, right) => compareText(left.label, right.label))
}

export function filterCoverageGroups(groups: readonly CoverageGroup[], query: string): CoverageGroup[] {
  const searchText = query.trim().toLowerCase()
  if (searchText === '') return [...groups]
  return groups
    .map((group) => ({
      ...group,
      controls: group.controls.filter((control) =>
        [control.controlId, control.title, ...control.coveredByRuleIds].some((text) => text.toLowerCase().includes(searchText)),
      ),
    }))
    .filter((group) => group.controls.length > 0)
}
