import { describe, expect, it } from 'vitest'
import type { ManualAttestationEntry } from '../chunking'
import { filterCoverageGroups, groupCoverageControls } from './coverageSummary'

function entry(id: string, title: string, supporters: string[]): ManualAttestationEntry {
  return { id, title, reason: '', additionalInfo: null, automatedSupportRuleIds: supporters }
}

const sources = [
  { name: 'asd_ism', display_name: 'ASD Information Security Manual' },
  { name: 'nist_800_53', display_name: 'NIST SP 800-53' },
]

const entries = [
  entry('nist_800_53.ac-2', 'Account management', ['mscp.os_guest_disabled']),
  entry('asd_ism.ism-1622', 'Event logs', ['mscp.os_audit_enabled', 'mscp.audit_flags']),
  entry('asd_ism.ism-0459', 'Media sanitisation', ['mscp.os_erase']),
]

describe('groupCoverageControls', () => {
  it('groups controls under their framework label, ordered by label then control id', () => {
    const groups = groupCoverageControls(entries, sources)
    expect(groups.map((group) => group.label)).toEqual(['ASD Information Security Manual', 'NIST SP 800-53'])
    expect(groups[0].controls.map((control) => control.controlId)).toEqual(['ism-0459', 'ism-1622'])
    expect(groups[0].controls[1]).toEqual({ controlId: 'ism-1622', title: 'Event logs', coveredByRuleIds: ['os_audit_enabled', 'audit_flags'] })
  })

  it('falls back to the source prefix for a control whose source is unknown', () => {
    const groups = groupCoverageControls([entry('mystery.x-1', 'Thing', [])], sources)
    expect(groups).toEqual([{ sourceName: 'mystery', label: 'mystery', controls: [{ controlId: 'x-1', title: 'Thing', coveredByRuleIds: [] }] }])
  })
})

describe('filterCoverageGroups', () => {
  const groups = groupCoverageControls(entries, sources)

  it('keeps everything for a blank query', () => {
    expect(filterCoverageGroups(groups, '  ')).toEqual(groups)
  })

  it('matches control ids, titles and covering rule ids, dropping empty groups', () => {
    expect(filterCoverageGroups(groups, 'ISM-1622').flatMap((group) => group.controls.map((control) => control.controlId))).toEqual(['ism-1622'])
    expect(filterCoverageGroups(groups, 'account').map((group) => group.label)).toEqual(['NIST SP 800-53'])
    expect(filterCoverageGroups(groups, 'os_erase').flatMap((group) => group.controls.map((control) => control.controlId))).toEqual(['ism-0459'])
    expect(filterCoverageGroups(groups, 'zzz')).toEqual([])
  })
})
