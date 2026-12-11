import type { GenerateOutput } from '../../logic/generate/platforms'
import type { ReviewRowPlatform } from '../../logic/generate/reviewRows'
import { rulePlatformKey } from '../../logic/platformGroups'
import type { RuleIncludeChoice } from './RuleNoteIcon'
import type { ReviewRuleView } from './ScopeGroupPanel'

export const OUTPUT_MARKERS: Record<GenerateOutput, { letter: string; label: string }> = {
  compliance: { letter: 'C', label: 'Compliance policy' },
  configuration: { letter: 'P', label: 'Configuration profile' },
  remediation: { letter: 'R', label: 'Remediation script' },
}

// In the download when it is built on at least one platform. A rule the generator rejects on a platform is never
// built there, whatever its scope choice says.
export function isInDownload(rule: ReviewRuleView): boolean {
  return rule.platforms.some((platformView) => platformView.inDownload)
}

// The outputs of the platforms that build the rule, or every output it can have while none does.
export function outputsInDownload(rule: ReviewRuleView): readonly GenerateOutput[] {
  const building = rule.platforms.filter((platformView) => platformView.inDownload)
  if (building.length === 0) return rule.scopedRule.outputs
  return [...new Set(building.flatMap((platformView) => platformView.outputs))]
}

// The labels of the platforms that build the rule.
export function platformsInDownload(rule: ReviewRuleView): string[] {
  return rule.platforms.filter((platformView) => platformView.inDownload).map((platformView) => platformView.label)
}

export function includeChoicesOf(rule: ReviewRuleView): RuleIncludeChoice[] {
  return rule.platforms.flatMap((platformView) => (platformView.includeChoice === undefined ? [] : [platformView.includeChoice]))
}

// The wizard's stored include choices, keyed by rulePlatformKey, and how to change them.
export interface IncludeChoiceStore {
  allVersionsKeys: readonly string[]
  userSettingKeys: readonly string[]
  onSetAllVersions: (key: string, include: boolean) => void
  onSetUserSettings: (key: string, include: boolean) => void
}

export function includeChoiceOn(ruleId: string, platformRow: ReviewRowPlatform, store: IncludeChoiceStore): RuleIncludeChoice | undefined {
  const kind = platformRow.includeChoice
  if (kind === null) return undefined
  const key = rulePlatformKey(ruleId, platformRow.platformId)
  const [keys, onSet] = kind === 'all-versions' ? [store.allVersionsKeys, store.onSetAllVersions] : [store.userSettingKeys, store.onSetUserSettings]
  return { platformId: platformRow.platformId, kind, included: keys.includes(key), onSetIncluded: (include) => onSet(key, include) }
}
