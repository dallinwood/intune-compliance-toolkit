import { platformGroups } from '../platformGroups'
import { isOutputSupported, isPlatformSupported } from './registry'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import type { RemediationPackaging } from './remediationPackages'
import type { RuleOverride } from './scope'

export type WizardStep = 'outputs' | 'cover' | 'values' | 'review'

export interface WizardChoices {
  step: WizardStep
  outputs: GenerateOutput[]
  platform: GeneratePlatformId | null
  mode: 'frameworks' | 'selected'
  // Source names of the chosen frameworks; benchmarks only narrow a chosen framework.
  frameworks: string[]
  benchmarks: string[]
  followRelated: boolean
  disabledLinkedGroups: string[]
  ruleOverrides: Record<string, RuleOverride>
  // Rules mSCP maps to no macOS version that the user chose to include for every version anyway.
  includeAllVersionsRuleIds: string[]
  // Windows rules on the signed-in user's settings that the user chose to include although they run as SYSTEM.
  includeUserSettingRuleIds: string[]
  valuesFilter: 'needed' | 'all' | null
  remediationPackaging: RemediationPackaging
}

export const DEFAULT_WIZARD_CHOICES: WizardChoices = {
  step: 'outputs',
  outputs: [],
  platform: null,
  mode: 'frameworks',
  frameworks: [],
  benchmarks: [],
  followRelated: false,
  disabledLinkedGroups: [],
  ruleOverrides: {},
  includeAllVersionsRuleIds: [],
  includeUserSettingRuleIds: [],
  valuesFilter: null,
  remediationPackaging: 'section',
}

export interface NormalizeContext {
  offeredFrameworks: ReadonlySet<string>
  offeredBenchmarks: ReadonlySet<string>
  frameworksByBenchmark: ReadonlyMap<string, readonly string[]>
  scopeRuleIds: ReadonlySet<string>
  linkedGroupKeys: ReadonlySet<string>
  selectedCount: number
}

function toggled<Value>(values: readonly Value[], value: Value): Value[] {
  return values.includes(value) ? values.filter((existing) => existing !== value) : [...values, value]
}

export function toggleOutput(choices: WizardChoices, output: GenerateOutput): WizardChoices {
  return { ...choices, outputs: toggled(choices.outputs, output) }
}

export function choosePlatform(choices: WizardChoices, platform: GeneratePlatformId | null): WizardChoices {
  return { ...choices, platform }
}

export function chooseMode(choices: WizardChoices, mode: WizardChoices['mode']): WizardChoices {
  return { ...choices, mode }
}

export function toggleFramework(choices: WizardChoices, sourceName: string, frameworkBenchmarks: readonly string[]): WizardChoices {
  const frameworks = toggled(choices.frameworks, sourceName)
  if (frameworks.includes(sourceName)) return { ...choices, frameworks }
  return { ...choices, frameworks, benchmarks: choices.benchmarks.filter((benchmark) => !frameworkBenchmarks.includes(benchmark)) }
}

export function toggleBenchmark(choices: WizardChoices, benchmark: string): WizardChoices {
  return { ...choices, benchmarks: toggled(choices.benchmarks, benchmark) }
}

export function setLinkedGroupEnabled(choices: WizardChoices, groupKey: string, enabled: boolean): WizardChoices {
  const remaining = choices.disabledLinkedGroups.filter((existing) => existing !== groupKey)
  return { ...choices, disabledLinkedGroups: enabled ? remaining : [...remaining, groupKey] }
}

export function setRuleOverride(choices: WizardChoices, ruleId: string, override: RuleOverride | null): WizardChoices {
  const { [ruleId]: _removed, ...remaining } = choices.ruleOverrides
  return { ...choices, ruleOverrides: override === null ? remaining : { ...remaining, [ruleId]: override } }
}

export function setIncludeAllVersions(choices: WizardChoices, ruleId: string, include: boolean): WizardChoices {
  const remaining = choices.includeAllVersionsRuleIds.filter((existing) => existing !== ruleId)
  return { ...choices, includeAllVersionsRuleIds: include ? [...remaining, ruleId] : remaining }
}

export function setIncludeUserSettings(choices: WizardChoices, ruleId: string, include: boolean): WizardChoices {
  const remaining = choices.includeUserSettingRuleIds.filter((existing) => existing !== ruleId)
  return { ...choices, includeUserSettingRuleIds: include ? [...remaining, ruleId] : remaining }
}

function sameItems(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, position) => item === right[position])
}

// Returns the same object when nothing needs pruning, so a store update with
// the result does not trigger another render.
export function normalizeChoices(choices: WizardChoices, context: NormalizeContext): WizardChoices {
  const outputs = choices.outputs.filter(isOutputSupported)
  // A saved platform the platforms file no longer lists is dropped. With no output chosen yet there is
  // nothing else to contradict the platform.
  const isListedPlatform = platformGroups().some((group) => group.id === choices.platform)
  const keepsPlatform = isListedPlatform && (outputs.length === 0 || isPlatformSupported(choices.platform as string, outputs))
  const platform = keepsPlatform ? choices.platform : null
  // A round-1 state chose benchmarks only; each stands for every framework carrying it.
  const claimedFrameworks =
    choices.frameworks.length === 0 && choices.benchmarks.length > 0
      ? [...new Set(choices.benchmarks.flatMap((benchmark) => context.frameworksByBenchmark.get(benchmark) ?? []))]
      : choices.frameworks
  const frameworks = claimedFrameworks.filter((framework) => context.offeredFrameworks.has(framework))
  const benchmarks = choices.benchmarks.filter(
    (benchmark) =>
      context.offeredBenchmarks.has(benchmark) &&
      (context.frameworksByBenchmark.get(benchmark) ?? []).some((framework) => frameworks.includes(framework)),
  )
  // With no output chosen no rule is generatable, so the scope is empty; pruning against it would wipe
  // the user's framework switches and rule choices just for unticking the last output on the way to another.
  const canPruneAgainstScope = outputs.length > 0
  const disabledLinkedGroups = canPruneAgainstScope
    ? choices.disabledLinkedGroups.filter((groupKey) => context.linkedGroupKeys.has(groupKey))
    : choices.disabledLinkedGroups
  const overrideEntries = Object.entries(choices.ruleOverrides)
  const keptOverrideEntries = canPruneAgainstScope ? overrideEntries.filter(([ruleId]) => context.scopeRuleIds.has(ruleId)) : overrideEntries
  const includeAllVersionsRuleIds = canPruneAgainstScope
    ? choices.includeAllVersionsRuleIds.filter((ruleId) => context.scopeRuleIds.has(ruleId))
    : choices.includeAllVersionsRuleIds
  const includeUserSettingRuleIds = canPruneAgainstScope
    ? choices.includeUserSettingRuleIds.filter((ruleId) => context.scopeRuleIds.has(ruleId))
    : choices.includeUserSettingRuleIds
  const mode = choices.mode === 'selected' && context.selectedCount === 0 ? 'frameworks' : choices.mode

  const unchanged =
    sameItems(outputs, choices.outputs) &&
    platform === choices.platform &&
    sameItems(frameworks, choices.frameworks) &&
    sameItems(benchmarks, choices.benchmarks) &&
    sameItems(disabledLinkedGroups, choices.disabledLinkedGroups) &&
    keptOverrideEntries.length === overrideEntries.length &&
    sameItems(includeAllVersionsRuleIds, choices.includeAllVersionsRuleIds) &&
    sameItems(includeUserSettingRuleIds, choices.includeUserSettingRuleIds) &&
    mode === choices.mode
  if (unchanged) return choices

  return {
    ...choices,
    outputs,
    platform,
    frameworks,
    benchmarks,
    disabledLinkedGroups,
    ruleOverrides: Object.fromEntries(keptOverrideEntries),
    includeAllVersionsRuleIds,
    includeUserSettingRuleIds,
    mode,
  }
}

export type StepState = 'done' | 'current' | 'available' | 'locked'

export interface StepCompletion {
  outputsChosen: boolean
  coverageHasRules: boolean
}

// A step the run does not have (the values step without value rules) is reported as locked and never shown.
export function stepStates(steps: readonly WizardStep[], current: WizardStep, completion: StepCompletion): Record<WizardStep, StepState> {
  const gateHolds: Record<WizardStep, boolean> = {
    outputs: completion.outputsChosen,
    cover: completion.coverageHasRules,
    values: true,
    review: true,
  }
  const currentPosition = steps.indexOf(current)
  const states: Record<WizardStep, StepState> = { outputs: 'locked', cover: 'locked', values: 'locked', review: 'locked' }
  steps.forEach((step, position) => {
    if (position < currentPosition) states[step] = 'done'
    else if (position === currentPosition) states[step] = 'current'
    else states[step] = steps.slice(0, position).every((earlierStep) => gateHolds[earlierStep]) ? 'available' : 'locked'
  })
  return states
}
