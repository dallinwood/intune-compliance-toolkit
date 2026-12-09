import { describe, expect, it } from 'vitest'
import type { GenerateCheck } from '../generateChecks'
import { matchesNotesFilter, ruleNotes, topSeverity } from './ruleNotes'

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
      { severity: 'info', message: 'Changed in the newest release.', detail: null, checkId: 'changed-in-newest-release' },
    ])
    expect(byRule.get('mscp.pwpolicy')).toHaveLength(2)
    expect(byRule.get('mscp.pwpolicy')?.[0]).toEqual({
      severity: 'warning',
      message: 'Left out until each has a value.',
      detail: 'Value must be a whole number.',
      checkId: 'organization-value',
    })
  })

  it('keeps rule-less checks as general', () => {
    const { byRule, general } = ruleNotes([unavailableCheck, releaseCheck])
    expect(general).toEqual([unavailableCheck])
    expect(byRule.has('mscp.gatekeeper')).toBe(true)
  })

  it('filters rules to all, those with any note, or those with a warning', () => {
    const { byRule } = ruleNotes([releaseCheck, valueCheck])
    const warned = byRule.get('mscp.pwpolicy') ?? []
    const noted = byRule.get('mscp.gatekeeper') ?? []
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'all'))).toEqual([true, true, true])
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'notes'))).toEqual([false, true, true])
    expect([[], noted, warned].map((notes) => matchesNotesFilter(notes, 'warnings'))).toEqual([false, false, true])
  })

  it('warning wins the icon when a rule has both', () => {
    const { byRule } = ruleNotes([releaseCheck, valueCheck])
    expect(topSeverity(byRule.get('mscp.pwpolicy') ?? [])).toBe('warning')
    expect(topSeverity(byRule.get('mscp.gatekeeper') ?? [])).toBe('info')
  })
})
