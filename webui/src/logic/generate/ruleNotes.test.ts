import { describe, expect, it } from 'vitest'
import type { GenerateCheck } from '../generateChecks'
import { matchesNotesFilter, matchesRuleFilter, notInDownloadReasons, ruleNotes, rulesWithWarningIds, topSeverity } from './ruleNotes'

const valueCheck: GenerateCheck = {
  id: 'organization-value',
  severity: 'warning',
  message: 'Left out until each has a value.',
  occurrences: [{ ruleId: 'mscp.pwpolicy', title: 'Password length', detail: 'Value must be a whole number.' }],
}
const releaseCheck: GenerateCheck = {
  id: 'changed-in-newest-release',
  severity: 'info',
  message: 'Changed in the newest release.',
  occurrences: [
    { ruleId: 'mscp.pwpolicy', title: 'Password length', detail: 'Behaviour since 1.0' },
    { ruleId: 'mscp.gatekeeper', title: 'Gatekeeper', detail: null },
  ],
}
const unavailableCheck: GenerateCheck = { id: 'history-unavailable', severity: 'info', message: 'History could not be loaded.', occurrences: [] }

describe('ruleNotes', () => {
  it('turns occurrences into per-rule notes', () => {
    const { byRule } = ruleNotes([valueCheck, releaseCheck])
    expect(byRule.get('mscp.gatekeeper')).toEqual([
      { severity: 'info', message: 'Changed in the newest release.', detail: null, checkId: 'changed-in-newest-release', platformId: null },
    ])
    expect(byRule.get('mscp.pwpolicy')).toHaveLength(2)
    expect(byRule.get('mscp.pwpolicy')?.[0]).toEqual({
      severity: 'warning',
      message: 'Left out until each has a value.',
      detail: 'Value must be a whole number.',
      checkId: 'organization-value',
      platformId: null,
    })
  })

  it('keeps rule-less checks as general', () => {
    const { byRule, general } = ruleNotes([unavailableCheck, releaseCheck])
    expect(general).toEqual([unavailableCheck])
    expect(byRule.has('mscp.gatekeeper')).toBe(true)
  })

  it('filters rules to all, those with an info note, or those with a warning', () => {
    const { byRule } = ruleNotes([releaseCheck, valueCheck])
    const warned = byRule.get('mscp.pwpolicy') ?? []
    const noted = byRule.get('mscp.gatekeeper') ?? []
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'all'))).toEqual([true, true, true])
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'notes'))).toEqual([false, true, true])
    expect(matchesNotesFilter(warned.filter((note) => note.severity === 'warning'), 'notes')).toBe(false)
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'warnings'))).toEqual([false, false, true])
  })

  it('warning wins the icon when a rule has both', () => {
    const { byRule } = ruleNotes([releaseCheck, valueCheck])
    expect(topSeverity(byRule.get('mscp.pwpolicy') ?? [])).toBe('warning')
    expect(topSeverity(byRule.get('mscp.gatekeeper') ?? [])).toBe('info')
  })
})

describe('rulesWithWarningIds', () => {
  it('lists exactly the rules the warnings filter shows', () => {
    const { byRule } = ruleNotes([valueCheck, releaseCheck])
    const warningIds = rulesWithWarningIds(byRule)
    const filteredIds = [...byRule.keys()].filter((ruleId) => matchesNotesFilter(byRule.get(ruleId) ?? [], 'warnings'))

    expect(warningIds).toEqual(new Set(filteredIds))
    expect(warningIds).toEqual(new Set(['mscp.pwpolicy']))
  })
})

describe('matchesRuleFilter', () => {
  const warningNote = { severity: 'warning', message: 'm', detail: null, checkId: 'organization-value', platformId: null } as const

  it('shows only rules the download lacks for the not-in-download filter', () => {
    expect(matchesRuleFilter({ notes: [], notInDownload: true }, 'not-in-download')).toBe(true)
    expect(matchesRuleFilter({ notes: [warningNote], notInDownload: false }, 'not-in-download')).toBe(false)
  })

  it('leaves the other filters to the notes', () => {
    expect(matchesRuleFilter({ notes: [warningNote], notInDownload: false }, 'warnings')).toBe(true)
    expect(matchesRuleFilter({ notes: [], notInDownload: true }, 'notes')).toBe(false)
    expect(matchesRuleFilter({ notes: [], notInDownload: false }, 'all')).toBe(true)
  })
})

describe('notInDownloadReasons', () => {
  it('lists only the reasons present, with their counts', () => {
    expect(notInDownloadReasons({ needsValue: 30, noMacosVersion: 2, runAsSystem: 0, cannotGenerate: 2, couldNotLoad: 0 })).toBe(
      "30 still need a value · 2 have no macOS version listed · 2 can't be generated",
    )
    expect(notInDownloadReasons({ needsValue: 0, noMacosVersion: 0, runAsSystem: 13, cannotGenerate: 0, couldNotLoad: 0 })).toBe(
      "13 run as SYSTEM and can't read the signed-in user's settings",
    )
    expect(notInDownloadReasons({ needsValue: 0, noMacosVersion: 0, runAsSystem: 1, cannotGenerate: 0, couldNotLoad: 0 })).toBe(
      "1 runs as SYSTEM and can't read the signed-in user's settings",
    )
    expect(notInDownloadReasons({ needsValue: 1, noMacosVersion: 0, runAsSystem: 0, cannotGenerate: 0, couldNotLoad: 1 })).toBe('1 still needs a value · 1 could not be loaded')
  })
})
