// Structured pre-generation checks for the Generate screen: a fixed catalogue
// of checks, each with a stable id and severity, built from plain inputs so
// the screen only gathers data and renders the result.
import { KIND_LABELS } from './changeLabels'
import type { CustomChangeStatus } from './customChangeNotice'
import type { HistoryIndex } from './historyIndex'
import type { SkippedOverlay } from './overlays'
import { CHANGE_KINDS, type ChangeKind } from './ruleChanges'
import { SYSTEM_USER_SETTINGS_NOTE, SYSTEM_USER_SETTINGS_REASON } from './powershellPlan'
import { upstreamRuleId } from './ruleDisplay'

export type CheckSeverity = 'error' | 'warning' | 'info'

export const GENERATE_CHECK_IDS = [
  'organization-value',
  'cannot-generate',
  'no-macos-version',
  'included-for-all-versions',
  'runs-as-system',
  'included-as-system',
  'custom-changes-not-applied',
  'custom-changes-outdated',
  'custom-changes-older-release',
  'changed-in-newest-release',
  'history-unavailable',
] as const

export type GenerateCheckId = (typeof GENERATE_CHECK_IDS)[number]

export interface CheckOccurrence {
  ruleId: string
  title: string
  detail: string | null
}

export interface GenerateCheck {
  id: GenerateCheckId
  severity: CheckSeverity
  message: string
  occurrences: CheckOccurrence[]
}

export type CustomChangeResult =
  | { kind: 'compared'; status: CustomChangeStatus; releaseLabel: string }
  | { kind: 'unknown'; release: string }

export type NewestReleaseChange =
  | { kind: 'changed'; kinds: ChangeKind[]; previousLabel: string }
  | { kind: 'added'; currentLabel: string }

export interface GenerateCheckInput {
  // Rules left out of the download until they have a valid organisation value.
  needsValue: readonly { id: string; title: string; reason: string }[]
  // Rules the generator cannot build a check for, with no way to include them.
  cannotGenerate: readonly { id: string; title: string; reason: string }[]
  // Rules left out only because mSCP lists no macOS version; the user may include them for every version.
  noMacosVersion: readonly { id: string; title: string }[]
  // Rules mSCP maps to no macOS version that the user included for every version.
  includedForAllVersions: readonly { id: string; title: string }[]
  // Windows rules on the signed-in user's settings, left out of the download because everything runs as SYSTEM.
  leftOutAsSystem: readonly { id: string; title: string }[]
  // The same rules when the user included them anyway.
  includedAsSystem: readonly { id: string; title: string }[]
  skippedCustomChanges: readonly { ruleId: string; title: string; skipped: readonly SkippedOverlay[] }[]
  customChanges: readonly { ruleId: string; title: string; result: CustomChangeResult }[]
  newestReleaseChanges: readonly { ruleId: string; title: string; change: NewestReleaseChange }[]
  historyUnavailableSourceLabels: readonly string[]
}

const SEVERITY_BY_CHECK_ID: Record<GenerateCheckId, CheckSeverity> = {
  'organization-value': 'warning',
  'cannot-generate': 'warning',
  'no-macos-version': 'warning',
  'included-for-all-versions': 'warning',
  'runs-as-system': 'warning',
  'included-as-system': 'warning',
  'custom-changes-not-applied': 'warning',
  'custom-changes-outdated': 'warning',
  'custom-changes-older-release': 'info',
  'changed-in-newest-release': 'info',
  'history-unavailable': 'info',
}

const SEVERITY_ORDER: readonly CheckSeverity[] = ['error', 'warning', 'info']

const STATIC_MESSAGES: Record<Exclude<GenerateCheckId, 'history-unavailable'>, string> = {
  'organization-value':
    'Left out of the download until each has a valid organisation value. Set them in the Set values step.',
  'cannot-generate': "Can't be generated, so it is left out of the download.",
  'no-macos-version': "mSCP doesn't list which macOS versions this rule applies to, so it's left out of the download.",
  'included-for-all-versions': 'Included for all macOS versions. It may not behave correctly on every version.',
  'runs-as-system': SYSTEM_USER_SETTINGS_REASON,
  'included-as-system': SYSTEM_USER_SETTINGS_NOTE,
  'custom-changes-not-applied':
    'Custom changes could not be applied to these rules; they are shown and generated as imported.',
  'custom-changes-outdated':
    'Custom changes were written for an older release, and the rule has since changed in a field they touch. Review them before deploying.',
  'custom-changes-older-release':
    'Custom changes were written for an older release; the rule has not changed in any field they touch.',
  'changed-in-newest-release':
    'Changed in the newest release of its framework. What it checks or where it applies may differ from earlier bundles.',
}

const KINDS_THAT_CHANGE_THE_CHECK: readonly ChangeKind[] = ['behaviour', 'scope']

export function newestReleaseChange(history: HistoryIndex, ruleId: string): NewestReleaseChange | null {
  if (history.releases.length < 2) return null
  const entry = history.rules[ruleId]
  if (!entry) return null
  const currentPosition = history.releases.length - 1
  const current = entry.versions[currentPosition]
  if (!current) return null
  const previous = entry.versions[currentPosition - 1]
  if (!previous) return { kind: 'added', currentLabel: history.releases[currentPosition].label }
  const kinds = CHANGE_KINDS.filter(
    (kind) => KINDS_THAT_CHANGE_THE_CHECK.includes(kind) && previous[kind] !== current[kind],
  )
  if (kinds.length === 0) return null
  return { kind: 'changed', kinds, previousLabel: history.releases[currentPosition - 1].label }
}

function compareOccurrences(first: CheckOccurrence, second: CheckOccurrence): number {
  const byRule = upstreamRuleId(first.ruleId).localeCompare(upstreamRuleId(second.ruleId))
  if (byRule !== 0) return byRule
  return (first.detail ?? '').localeCompare(second.detail ?? '')
}

function customChangeOccurrence(entry: GenerateCheckInput['customChanges'][number]): CheckOccurrence {
  const { ruleId, title, result } = entry
  if (result.kind === 'unknown') {
    return { ruleId, title, detail: `Written for ${result.release}; could not compare with the release history.` }
  }
  if (result.status.kind === 'touched') {
    return { ruleId, title, detail: `Written for ${result.releaseLabel}; changed: ${result.status.labels.join(', ')}` }
  }
  return { ruleId, title, detail: `Written for ${result.releaseLabel}` }
}

function isOutdated(result: CustomChangeResult): boolean {
  return result.kind === 'unknown' || result.status.kind === 'touched'
}

function newestReleaseDetail(change: NewestReleaseChange): string {
  if (change.kind === 'added') return `New in ${change.currentLabel}`
  return `${change.kinds.map((kind) => KIND_LABELS[kind]).join(', ')} since ${change.previousLabel}`
}

export function buildGenerateChecks(input: GenerateCheckInput): GenerateCheck[] {
  const occurrencesById: Record<Exclude<GenerateCheckId, 'history-unavailable'>, CheckOccurrence[]> = {
    'organization-value': input.needsValue.map(({ id, title, reason }) => ({ ruleId: id, title, detail: reason })),
    'cannot-generate': input.cannotGenerate.map(({ id, title, reason }) => ({ ruleId: id, title, detail: reason })),
    'no-macos-version': input.noMacosVersion.map(({ id, title }) => ({ ruleId: id, title, detail: null })),
    'included-for-all-versions': input.includedForAllVersions.map(({ id, title }) => ({ ruleId: id, title, detail: null })),
    'runs-as-system': input.leftOutAsSystem.map(({ id, title }) => ({ ruleId: id, title, detail: null })),
    'included-as-system': input.includedAsSystem.map(({ id, title }) => ({ ruleId: id, title, detail: null })),
    'custom-changes-not-applied': input.skippedCustomChanges.flatMap(({ ruleId, title, skipped }) =>
      skipped.map(({ overlayId, message }) => ({ ruleId, title, detail: `${overlayId}: ${message}` })),
    ),
    'custom-changes-outdated': input.customChanges
      .filter((entry) => isOutdated(entry.result))
      .map(customChangeOccurrence),
    'custom-changes-older-release': input.customChanges
      .filter((entry) => !isOutdated(entry.result))
      .map(customChangeOccurrence),
    'changed-in-newest-release': input.newestReleaseChanges.map(({ ruleId, title, change }) => ({
      ruleId,
      title,
      detail: newestReleaseDetail(change),
    })),
  }

  const checks: GenerateCheck[] = []
  for (const id of GENERATE_CHECK_IDS) {
    if (id === 'history-unavailable') {
      if (input.historyUnavailableSourceLabels.length === 0) continue
      checks.push({
        id,
        severity: SEVERITY_BY_CHECK_ID[id],
        message: `Release history could not be loaded for ${input.historyUnavailableSourceLabels.join(', ')}, so release checks were skipped for their rules.`,
        occurrences: [],
      })
      continue
    }
    const occurrences = occurrencesById[id]
    if (occurrences.length === 0) continue
    checks.push({
      id,
      severity: SEVERITY_BY_CHECK_ID[id],
      message: STATIC_MESSAGES[id],
      occurrences: [...occurrences].sort(compareOccurrences),
    })
  }

  // Array.prototype.sort is stable, so equal severities keep catalogue order.
  return checks.sort((first, second) => SEVERITY_ORDER.indexOf(first.severity) - SEVERITY_ORDER.indexOf(second.severity))
}
