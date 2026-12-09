import type { ManifestSource } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { compareText } from '../catalogIndex'
import { termLabel, type VocabularyIndex } from '../vocabulary'
import type { GeneratePlatform } from './platforms'

export interface FrameworkOption {
  sourceName: string
  label: string
  kind: 'platform' | 'control'
  benchmarks: { code: string; label: string }[]
}

const CONTROL_FRAMEWORK_SOURCES: readonly string[] = ['asd_ism', 'asd_e4eit', 'nist_800_53', 'nist_800_171']

export function frameworkOptions(
  rows: readonly RuleRow[],
  sources: readonly ManifestSource[],
  platform: GeneratePlatform,
  vocabularyIndex: VocabularyIndex,
): FrameworkOption[] {
  const benchmarkCodesBySource = new Map<string, Set<string>>()
  for (const row of rows) {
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
  return [
    ...platform.sourceNames.map((sourceName) => optionFor(sourceName, 'platform')),
    ...CONTROL_FRAMEWORK_SOURCES.map((sourceName) => optionFor(sourceName, 'control')),
  ]
}
