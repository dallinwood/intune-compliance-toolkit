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

export type FrameworkGroup = 'ASD' | 'NIST' | 'Platform benchmarks'

export interface FrameworkCard {
  benchmark: string
  label: string
  group: FrameworkGroup
}

const GROUP_ORDER: readonly FrameworkGroup[] = ['ASD', 'NIST', 'Platform benchmarks']

function groupOf(option: FrameworkOption): FrameworkGroup {
  if (option.kind === 'platform') return 'Platform benchmarks'
  return option.sourceName.startsWith('asd_') ? 'ASD' : 'NIST'
}

// Transitional: one card per benchmark, until the step shows framework cards with their benchmarks nested.
export function benchmarkCardsOf(options: readonly FrameworkOption[]): FrameworkCard[] {
  const groupByBenchmark = new Map<string, FrameworkGroup>()
  const labelByBenchmark = new Map<string, string>()
  for (const option of [...options].sort((left, right) => Number(right.kind === 'control') - Number(left.kind === 'control'))) {
    for (const benchmark of option.benchmarks) {
      labelByBenchmark.set(benchmark.code, benchmark.label)
      if (option.kind === 'control' || !groupByBenchmark.has(benchmark.code)) groupByBenchmark.set(benchmark.code, groupOf(option))
    }
  }
  return [...groupByBenchmark]
    .map(([benchmark, group]) => ({ benchmark, group, label: labelByBenchmark.get(benchmark) ?? benchmark }))
    .sort((left, right) => GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group) || compareText(left.label, right.label))
}
