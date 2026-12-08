import type { RuleRow } from '../../types/rule-row'
import { compareText } from '../catalogIndex'
import { termLabel, type VocabularyIndex } from '../vocabulary'
import { isRowOnPlatform, type GeneratePlatform } from './platforms'

export type FrameworkGroup = 'ASD' | 'NIST' | 'Platform benchmarks'

export interface FrameworkCard {
  benchmark: string
  label: string
  group: FrameworkGroup
}

const CONTROL_FRAMEWORK_GROUP_BY_SOURCE: Readonly<Record<string, FrameworkGroup>> = {
  asd_ism: 'ASD',
  asd_e4eit: 'ASD',
  nist_800_53: 'NIST',
  nist_800_171: 'NIST',
}

const GROUP_ORDER: readonly FrameworkGroup[] = ['ASD', 'NIST', 'Platform benchmarks']

export function frameworkCards(
  rows: readonly RuleRow[],
  platform: GeneratePlatform,
  vocabularyIndex: VocabularyIndex,
): FrameworkCard[] {
  const groupByBenchmark = new Map<string, FrameworkGroup>()
  for (const row of rows) {
    const controlGroup = CONTROL_FRAMEWORK_GROUP_BY_SOURCE[row.sourceName]
    if (controlGroup === undefined && !isRowOnPlatform(row, platform)) continue
    for (const benchmark of row.benchmarks) {
      if (controlGroup !== undefined) groupByBenchmark.set(benchmark, controlGroup)
      else if (!groupByBenchmark.has(benchmark)) groupByBenchmark.set(benchmark, 'Platform benchmarks')
    }
  }
  return [...groupByBenchmark]
    .map(([benchmark, group]) => ({ benchmark, group, label: termLabel(vocabularyIndex, 'benchmarks', benchmark) }))
    .sort(
      (left, right) =>
        GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group) || compareText(left.label, right.label),
    )
}
