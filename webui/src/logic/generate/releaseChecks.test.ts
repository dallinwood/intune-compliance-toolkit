import { describe, expect, it } from 'vitest'
import type { FetchedRule } from '../../hooks/useFetchedRules'
import type { OverlayApplication } from '../overlays'
import { inlineRule } from '../testRuleFixtures'
import { releaseCheckInputOf, releaseChecksFor, type ReleaseChecksResult } from './releaseChecks'

function fetchedRule(upstreamId: string, applied: OverlayApplication[]): FetchedRule {
  const rule = inlineRule({ upstreamId })
  return { ref: { id: rule.id, path: `${rule.id}.json` }, rule, overlaid: { rule, provenance: new Map(), applied, skipped: [] } }
}

describe('releaseCheckInputOf', () => {
  it('takes every rule and only the custom changes written for another release', () => {
    const current: OverlayApplication = { overlayId: 'current', release: 'r2', stale: false }
    const stale: OverlayApplication = { overlayId: 'stale', release: 'r1', stale: true }
    const plain = fetchedRule('plain', [])
    const customised = fetchedRule('customised', [current, stale])

    const input = releaseCheckInputOf([plain, customised])

    expect(input.rules).toEqual([plain.rule, customised.rule])
    expect(input.staleApplications).toEqual([{ rule: customised.rule, application: stale }])
  })
})

describe('releaseChecksFor', () => {
  const result: ReleaseChecksResult = {
    customChanges: [
      { ruleId: 'mscp.kept', title: 'Kept', result: { kind: 'unknown', release: 'r1' } },
      { ruleId: 'mscp.dropped', title: 'Dropped', result: { kind: 'unknown', release: 'r1' } },
    ],
    newestReleaseChanges: [
      { ruleId: 'mscp.kept', title: 'Kept', change: { kind: 'added', currentLabel: 'R2' } },
      { ruleId: 'mscp.dropped', title: 'Dropped', change: { kind: 'added', currentLabel: 'R2' } },
    ],
    historyUnavailableSourceLabels: ['ASD ISM'],
  }

  it('keeps only the entries for the given rules and every history-unavailable source', () => {
    const filtered = releaseChecksFor(result, new Set(['mscp.kept']))

    expect(filtered.customChanges.map((entry) => entry.ruleId)).toEqual(['mscp.kept'])
    expect(filtered.newestReleaseChanges.map((entry) => entry.ruleId)).toEqual(['mscp.kept'])
    expect(filtered.historyUnavailableSourceLabels).toEqual(['ASD ISM'])
  })
})
