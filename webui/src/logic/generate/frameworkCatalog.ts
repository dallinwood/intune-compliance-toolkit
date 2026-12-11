import type { ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { NO_TARGET_KEY } from '../applicability'
import { compareText } from '../catalogIndex'
import { isRowOnGroup, type PlatformGroup } from '../platformGroups'
import { termLabel, type VocabularyIndex } from '../vocabulary'

export interface FrameworkOption {
  sourceName: string
  label: string
  kind: 'platform' | 'control'
  benchmarks: { code: string; label: string }[]
}

export function frameworkOptions(
  rows: readonly RuleRow[],
  sources: readonly ManifestSource[],
  platforms: readonly PlatformGroup[],
  vocabularyIndex: VocabularyIndex,
): FrameworkOption[] {
  const benchmarkCodesBySource = new Map<string, Set<string>>()
  const platformSources = new Set<string>()
  const sourcesWithUntargetedRules = new Set<string>()
  for (const row of rows) {
    if (platforms.some((platform) => isRowOnGroup(row, platform))) platformSources.add(row.sourceName)
    if (row.targetKeys.includes(NO_TARGET_KEY)) sourcesWithUntargetedRules.add(row.sourceName)
    const codes = benchmarkCodesBySource.get(row.sourceName) ?? new Set<string>()
    for (const benchmark of row.benchmarks) codes.add(benchmark)
    benchmarkCodesBySource.set(row.sourceName, codes)
  }
  const displayNameBySource = new Map(sources.map((source) => [source.name, source.display_name]))

  const optionFor = (sourceName: string, kind: FrameworkOption['kind']): FrameworkOption => ({
    sourceName,
    kind,
    label: displayNameBySource.get(sourceName) ?? sourceName,
    benchmarks: [...(benchmarkCodesBySource.get(sourceName) ?? [])]
      .map((code) => ({ code, label: termLabel(vocabularyIndex, 'benchmarks', code) }))
      .sort((left, right) => compareText(left.label, right.label)),
  })
  // Sources come in manifest order. A control framework (ISM, NIST) has rules that name no target; custom
  // content may give a few of its rules a target (an ISM control with a Windows script), which does not
  // make it a platform baseline.
  const sourceNames = sources.map((source) => source.name)
  const controlSources = sourceNames.filter((sourceName) => sourcesWithUntargetedRules.has(sourceName) && !platformSources.has(sourceName))
  return [
    ...sourceNames.filter((sourceName) => platformSources.has(sourceName)).map((sourceName) => optionFor(sourceName, 'platform')),
    ...controlSources.map((sourceName) => optionFor(sourceName, 'control')),
  ]
}
