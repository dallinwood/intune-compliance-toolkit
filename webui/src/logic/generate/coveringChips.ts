// The chips in the review step's "covering" strip: what the run covers, and what each part includes.

import type { FrameworkOption } from './frameworkCatalog'
import type { WizardChoices } from './wizardState'

export const ALL_OF_FRAMEWORK_LABEL = 'All of this framework'

export interface CoveringChip {
  key: string
  label: string
  // What the chip's popover lists; empty when there is nothing to add to the label.
  includes: string[]
}

export interface CoveringChipsInput {
  mode: WizardChoices['mode']
  selectedCount: number
  frameworks: readonly string[]
  benchmarks: readonly string[]
  options: readonly Pick<FrameworkOption, 'sourceName' | 'label' | 'benchmarks'>[]
  // Rules each benchmark brings for the platform, by framework; step 2 hides benchmarks with none, so the list does too.
  benchmarkRuleCounts: ReadonlyMap<string, ReadonlyMap<string, number>>
}

export function coveringChips({ mode, selectedCount, frameworks, benchmarks, options, benchmarkRuleCounts }: CoveringChipsInput): CoveringChip[] {
  if (mode === 'selected') return [{ key: 'selected-rules', label: `Your selected rules (${selectedCount})`, includes: [] }]
  return frameworks.map((sourceName) => {
    const option = options.find((candidate) => candidate.sourceName === sourceName)
    const frameworkBenchmarks = option?.benchmarks ?? []
    const chosen = frameworkBenchmarks.filter((benchmark) => benchmarks.includes(benchmark.code)).map((benchmark) => benchmark.label)
    const withRules = frameworkBenchmarks.filter((benchmark) => (benchmarkRuleCounts.get(sourceName)?.get(benchmark.code) ?? 0) > 0)
    const includes = chosen.length > 0 ? chosen : [ALL_OF_FRAMEWORK_LABEL, ...withRules.map((benchmark) => benchmark.label)]
    return { key: sourceName, label: option?.label ?? sourceName, includes }
  })
}
