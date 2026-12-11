import type { GenerateCheck, GenerateCheckId } from '../generateChecks'

export const NOTE_ICON_LABELS = { info: 'Note', warning: 'Needs attention' } as const

export interface RuleNote {
  severity: 'warning' | 'info'
  message: string
  detail: string | null
  checkId: GenerateCheckId
  // The chosen platform the note is about; null for a note about the rule itself, on every platform.
  platformId: string | null
}

export interface RuleNotes {
  byRule: Map<string, RuleNote[]>
  // Checks that are not about any one rule; they stay in the side summary.
  general: GenerateCheck[]
}

export function ruleNotes(checks: readonly GenerateCheck[], platformId: string | null = null): RuleNotes {
  const byRule = new Map<string, RuleNote[]>()
  const general: GenerateCheck[] = []
  for (const check of checks) {
    if (check.occurrences.length === 0) {
      general.push(check)
      continue
    }
    const severity = check.severity === 'info' ? 'info' : 'warning'
    for (const occurrence of check.occurrences) {
      const note: RuleNote = { severity, message: check.message, detail: occurrence.detail, checkId: check.id, platformId }
      byRule.set(occurrence.ruleId, [...(byRule.get(occurrence.ruleId) ?? []), note])
    }
  }
  return { byRule, general }
}

// "With notes" means informational notes; rules with warnings have their own filter.
export type NotesFilter = 'all' | 'notes' | 'warnings' | 'not-in-download'

export function matchesNotesFilter(notes: readonly RuleNote[], filter: Exclude<NotesFilter, 'not-in-download'>): boolean {
  if (filter === 'all') return true
  if (filter === 'notes') return notes.some((note) => note.severity === 'info')
  return notes.some((note) => note.severity === 'warning')
}

export function topSeverity(notes: readonly RuleNote[]): RuleNote['severity'] {
  return notes.some((note) => note.severity === 'warning') ? 'warning' : 'info'
}

export function matchesRuleFilter(rule: { notes: readonly RuleNote[]; notInDownload: boolean }, filter: NotesFilter): boolean {
  if (filter === 'not-in-download') return rule.notInDownload
  return matchesNotesFilter(rule.notes, filter)
}

export interface NotInDownloadCounts {
  needsValue: number
  noMacosVersion: number
  runAsSystem: number
  cannotGenerate: number
  couldNotLoad: number
}

export function notInDownloadReasons({ needsValue, noMacosVersion, runAsSystem, cannotGenerate, couldNotLoad }: NotInDownloadCounts): string {
  return [
    needsValue > 0 ? `${needsValue} ${needsValue === 1 ? 'still needs' : 'still need'} a value` : null,
    noMacosVersion > 0 ? `${noMacosVersion} ${noMacosVersion === 1 ? 'has' : 'have'} no macOS version listed` : null,
    runAsSystem > 0 ? `${runAsSystem} ${runAsSystem === 1 ? 'runs' : 'run'} as SYSTEM and can't read the signed-in user's settings` : null,
    cannotGenerate > 0 ? `${cannotGenerate} can't be generated` : null,
    couldNotLoad > 0 ? `${couldNotLoad} could not be loaded` : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')
}

// The rules the "With warnings" filter shows, so a count of them always matches the rows listed.
export function rulesWithWarningIds(byRule: ReadonlyMap<string, readonly RuleNote[]>): Set<string> {
  return new Set([...byRule].filter(([, notes]) => matchesNotesFilter(notes, 'warnings')).map(([ruleId]) => ruleId))
}
