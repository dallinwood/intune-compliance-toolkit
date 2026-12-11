import { platformGroups, rulePlatformKey } from '../platformGroups'
import { isOutputSupported, isPlatformSupported, unsupportedOutputs } from './registry'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import type { RemediationPackaging } from './remediationPackages'
import type { RuleOverride } from './scope'

export type WizardStep = 'outputs' | 'cover' | 'values' | 'review'

export interface WizardChoices {
  step: WizardStep
  outputs: GenerateOutput[]
  // In the platforms file's order.
  platforms: GeneratePlatformId[]
  mode: 'frameworks' | 'selected'
  // Source names of the chosen frameworks; benchmarks only narrow a chosen framework.
  frameworks: string[]
  benchmarks: string[]
  followRelated: boolean
  disabledLinkedGroups: string[]
  ruleOverrides: Record<string, RuleOverride>
  // The three per-rule choices below are keyed by rulePlatformKey.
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
  platforms: [],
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
  scopeRuleKeys: ReadonlySet<string>
  linkedGroupKeys: ReadonlySet<string>
  selectedCount: number
}

function toggled<Value>(values: readonly Value[], value: Value): Value[] {
  return values.includes(value) ? values.filter((existing) => existing !== value) : [...values, value]
}

export function toggleOutput(choices: WizardChoices, output: GenerateOutput): WizardChoices {
  return { ...choices, outputs: toggled(choices.outputs, output) }
}

export function togglePlatform(choices: WizardChoices, platformId: GeneratePlatformId): WizardChoices {
  const toggledIds = toggled(choices.platforms, platformId)
  const platforms = platformGroups()
    .map((group) => group.id)
    .filter((id) => toggledIds.includes(id))
  return { ...choices, platforms }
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

export function setRuleOverride(choices: WizardChoices, key: string, override: RuleOverride | null): WizardChoices {
  const { [key]: _removed, ...remaining } = choices.ruleOverrides
  return { ...choices, ruleOverrides: override === null ? remaining : { ...remaining, [key]: override } }
}

export function setIncludeAllVersions(choices: WizardChoices, key: string, include: boolean): WizardChoices {
  const remaining = choices.includeAllVersionsRuleIds.filter((existing) => existing !== key)
  return { ...choices, includeAllVersionsRuleIds: include ? [...remaining, key] : remaining }
}

export function setIncludeUserSettings(choices: WizardChoices, key: string, include: boolean): WizardChoices {
  const remaining = choices.includeUserSettingRuleIds.filter((existing) => existing !== key)
  return { ...choices, includeUserSettingRuleIds: include ? [...remaining, key] : remaining }
}

// The rule ids one platform holds in a list of rule-platform keys.
export function ruleIdsOnPlatform(keys: readonly string[], platformId: GeneratePlatformId): string[] {
  const prefix = rulePlatformKey('', platformId)
  return keys.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length))
}

export function overridesOnPlatform(
  ruleOverrides: Readonly<Record<string, RuleOverride>>,
  platformId: GeneratePlatformId,
): Record<string, RuleOverride> {
  const prefix = rulePlatformKey('', platformId)
  return Object.fromEntries(
    Object.entries(ruleOverrides)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, override]) => [key.slice(prefix.length), override]),
  )
}

function sameItems(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, position) => item === right[position])
}

// Returns the same object when nothing needs pruning, so a store update with
// the result does not trigger another render.
export function normalizeChoices(choices: WizardChoices, context: NormalizeContext): WizardChoices {
  const outputs = choices.outputs.filter(isOutputSupported)
  // A saved platform the platforms file no longer lists is dropped. A listed platform stays even when no
  // chosen output is built on it: the review reports that, so unticking an output never unticks a platform.
  const platforms = choices.platforms.filter((platformId) => platformGroups().some((group) => group.id === platformId))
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
  // With no output or no platform chosen no rule is generatable, so the scope is empty; pruning against it
  // would wipe the user's framework switches and rule choices just for unticking the last output or platform
  // on the way to another.
  const canPruneAgainstScope = outputs.length > 0 && platforms.length > 0
  // A chosen platform that builds nothing for the chosen outputs has no rules in the scope, so its keys would all
  // look stale; they are kept for when the user ticks an output it builds again.
  const keyPrefixesOfIdlePlatforms = platforms.filter((platformId) => !isPlatformSupported(platformId, outputs)).map((platformId) => rulePlatformKey('', platformId))
  const keyIsKept = (key: string) => context.scopeRuleKeys.has(key) || keyPrefixesOfIdlePlatforms.some((prefix) => key.startsWith(prefix))
  // A linked group is not tied to one platform, so it is only pruned when every chosen platform builds something.
  const canPruneLinkedGroups = canPruneAgainstScope && keyPrefixesOfIdlePlatforms.length === 0
  const disabledLinkedGroups = canPruneLinkedGroups
    ? choices.disabledLinkedGroups.filter((groupKey) => context.linkedGroupKeys.has(groupKey))
    : choices.disabledLinkedGroups
  const overrideEntries = Object.entries(choices.ruleOverrides)
  const keptOverrideEntries = canPruneAgainstScope ? overrideEntries.filter(([key]) => keyIsKept(key)) : overrideEntries
  const includeAllVersionsRuleIds = canPruneAgainstScope ? choices.includeAllVersionsRuleIds.filter(keyIsKept) : choices.includeAllVersionsRuleIds
  const includeUserSettingRuleIds = canPruneAgainstScope ? choices.includeUserSettingRuleIds.filter(keyIsKept) : choices.includeUserSettingRuleIds
  const mode = choices.mode === 'selected' && context.selectedCount === 0 ? 'frameworks' : choices.mode

  const unchanged =
    sameItems(outputs, choices.outputs) &&
    sameItems(platforms, choices.platforms) &&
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
    platforms,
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

// The first step is done with a platform, an output, and no chosen output that every chosen platform lacks.
export function outputsStepComplete(outputs: readonly GenerateOutput[], platforms: readonly GeneratePlatformId[]): boolean {
  return platforms.length > 0 && outputs.length > 0 && unsupportedOutputs(outputs, platforms).length === 0
}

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
