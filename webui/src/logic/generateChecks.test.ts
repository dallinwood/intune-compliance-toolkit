import { beforeEach, describe, expect, it } from 'vitest'
import type { HistoryIndex } from './historyIndex'
import type { KindFingerprints } from './ruleChanges'
import {
  buildGenerateChecks,
  newestReleaseChange,
  type GenerateCheckInput,
} from './generateChecks'
import { installCommittedPlatformGroups } from './testPlatformFixtures'

beforeEach(installCommittedPlatformGroups)

const EMPTY_INPUT: GenerateCheckInput = {
  needsValue: [],
  cannotGenerate: [],
  noMacosVersion: [],
  includedForAllVersions: [],
  leftOutAsSystem: [],
  includedAsSystem: [],
  skippedCustomChanges: [],
  customChanges: [],
  newestReleaseChanges: [],
  historyUnavailableSourceLabels: [],
}

function inputWith(overrides: Partial<GenerateCheckInput>): GenerateCheckInput {
  return { ...EMPTY_INPUT, ...overrides }
}

function fingerprints(overrides: Partial<KindFingerprints> = {}): KindFingerprints {
  return { behaviour: 'b1', scope: 's1', wording: 'w1', references: 'r1', ...overrides }
}

function historyWith(versions: (KindFingerprints | null)[]): HistoryIndex {
  return {
    schema_version: 1,
    source: 'mscp',
    releases: versions.map((_, position) => ({
      tag: `tag-${position}`,
      label: `Release ${position}`,
      published_date: '2026-01-01',
      index_path: `releases/tag-${position}/index.json`,
    })),
    rules: { 'mscp.rule.a': { title: 'Rule A', file: 'a.json', section: 'os', benchmarks: [], versions } },
  }
}

describe('buildGenerateChecks', () => {
  it('rules needing a value become one organization-value warning with the reason as detail', () => {
    const checks = buildGenerateChecks(
      inputWith({
        needsValue: [
          { id: 'mscp.b', title: 'B', reason: 'Needs an organization value' },
          { id: 'mscp.a', title: 'A', reason: 'Organization value is invalid: x' },
        ],
      }),
    )
    expect(checks).toHaveLength(1)
    expect(checks[0].id).toBe('organization-value')
    expect(checks[0].severity).toBe('warning')
    expect(checks[0].message).toBe('Left out of the download until each has a valid organisation value. Set them in the Set values step.')
    expect(checks[0].occurrences).toEqual([
      { ruleId: 'mscp.a', title: 'A', detail: 'Organization value is invalid: x' },
      { ruleId: 'mscp.b', title: 'B', detail: 'Needs an organization value' },
    ])
  })

  it('rules that cannot be generated become one warning with the reason as detail', () => {
    const checks = buildGenerateChecks(
      inputWith({ cannotGenerate: [{ id: 'mscp.os_gatekeeper_rearm', title: 'Rearm', reason: 'mSCP does not map this rule to any macOS version.' }] }),
    )
    expect(checks).toEqual([
      {
        id: 'cannot-generate',
        severity: 'warning',
        message: "Can't be generated, so it is left out of the download.",
        occurrences: [{ ruleId: 'mscp.os_gatekeeper_rearm', title: 'Rearm', detail: 'mSCP does not map this rule to any macOS version.' }],
      },
    ])
  })

  it('rules mSCP lists no macOS version for become a warning, not a cannot-generate one', () => {
    const checks = buildGenerateChecks(inputWith({ noMacosVersion: [{ id: 'mscp.os_gatekeeper_rearm', title: 'Rearm' }] }))
    expect(checks).toEqual([
      {
        id: 'no-macos-version',
        severity: 'warning',
        message: "mSCP doesn't list which macOS versions this rule applies to, so it's left out of the download.",
        occurrences: [{ ruleId: 'mscp.os_gatekeeper_rearm', title: 'Rearm', detail: null }],
      },
    ])
    expect(checks[0].message).not.toContain("can't be generated")
  })

  it('rules included for all macOS versions become a warning', () => {
    const checks = buildGenerateChecks(inputWith({ includedForAllVersions: [{ id: 'mscp.os_firewall_log_enable', title: 'Firewall log' }] }))
    expect(checks).toEqual([
      {
        id: 'included-for-all-versions',
        severity: 'warning',
        message: 'Included for all macOS versions. It may not behave correctly on every version.',
        occurrences: [{ ruleId: 'mscp.os_firewall_log_enable', title: 'Firewall log', detail: null }],
      },
    ])
  })

  it('user-setting rules left out, and ones included anyway, become warnings with the SYSTEM wording', () => {
    const checks = buildGenerateChecks(
      inputWith({
        leftOutAsSystem: [{ id: 'lockdown.19.1.1', title: 'Screen saver' }],
        includedAsSystem: [{ id: 'lockdown.19.1.2', title: 'Lock screen' }],
      }),
    )
    expect(checks).toEqual([
      {
        id: 'runs-as-system',
        severity: 'warning',
        message: "Runs as SYSTEM, so it can't check or change the signed-in user's setting.",
        occurrences: [{ ruleId: 'lockdown.19.1.1', title: 'Screen saver', detail: null }],
      },
      {
        id: 'included-as-system',
        severity: 'warning',
        message: "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user settings, not the signed-in user's.",
        occurrences: [{ ruleId: 'lockdown.19.1.2', title: 'Lock screen', detail: null }],
      },
    ])
  })

  it('skipped custom changes become a warning naming the custom change and message', () => {
    const checks = buildGenerateChecks(
      inputWith({
        skippedCustomChanges: [
          {
            ruleId: 'mscp.a',
            title: 'A',
            skipped: [
              { overlayId: 'custom-1', message: 'path missing' },
              { overlayId: 'custom-2', message: 'bad value' },
            ],
          },
        ],
      }),
    )
    expect(checks[0].id).toBe('custom-changes-not-applied')
    expect(checks[0].severity).toBe('warning')
    expect(checks[0].message).toBe(
      'Custom changes could not be applied to these rules; they are shown and generated as imported.',
    )
    expect(checks[0].occurrences.map((occurrence) => occurrence.detail)).toEqual([
      'custom-1: path missing',
      'custom-2: bad value',
    ])
  })

  it('a touched comparison is custom-changes-outdated with the changed labels', () => {
    const checks = buildGenerateChecks(
      inputWith({
        customChanges: [
          {
            ruleId: 'mscp.a',
            title: 'A',
            result: { kind: 'compared', status: { kind: 'touched', labels: ['Check', 'Fix'] }, releaseLabel: 'Sonoma 1' },
          },
        ],
      }),
    )
    expect(checks[0].id).toBe('custom-changes-outdated')
    expect(checks[0].severity).toBe('warning')
    expect(checks[0].message).toBe(
      'Custom changes were written for an older release, and the rule has since changed in a field they touch. Review them before deploying.',
    )
    expect(checks[0].occurrences[0].detail).toBe('Written for Sonoma 1; changed: Check, Fix')
  })

  it('an unknown comparison is custom-changes-outdated saying it could not compare', () => {
    const checks = buildGenerateChecks(
      inputWith({
        customChanges: [{ ruleId: 'mscp.a', title: 'A', result: { kind: 'unknown', release: 'v0.9' } }],
      }),
    )
    expect(checks[0].id).toBe('custom-changes-outdated')
    expect(checks[0].occurrences[0].detail).toBe('Written for v0.9; could not compare with the release history.')
  })

  it('untouched and unchanged comparisons are custom-changes-older-release notes', () => {
    const checks = buildGenerateChecks(
      inputWith({
        customChanges: [
          { ruleId: 'mscp.a', title: 'A', result: { kind: 'compared', status: { kind: 'untouched' }, releaseLabel: 'R1' } },
          { ruleId: 'mscp.b', title: 'B', result: { kind: 'compared', status: { kind: 'unchanged' }, releaseLabel: 'R2' } },
        ],
      }),
    )
    expect(checks).toHaveLength(1)
    expect(checks[0].id).toBe('custom-changes-older-release')
    expect(checks[0].severity).toBe('info')
    expect(checks[0].message).toBe(
      'Custom changes were written for an older release; the rule has not changed in any field they touch.',
    )
    expect(checks[0].occurrences.map((occurrence) => occurrence.detail)).toEqual(['Written for R1', 'Written for R2'])
  })

  it('formats changed-in-newest-release occurrences', () => {
    const checks = buildGenerateChecks(
      inputWith({
        newestReleaseChanges: [
          { ruleId: 'mscp.a', title: 'A', change: { kind: 'changed', kinds: ['behaviour', 'scope'], previousLabel: 'R1' } },
          { ruleId: 'mscp.b', title: 'B', change: { kind: 'added', currentLabel: 'R2' } },
        ],
      }),
    )
    expect(checks[0].id).toBe('changed-in-newest-release')
    expect(checks[0].message).toBe(
      'Changed in the newest release of its framework. What it checks or where it applies may differ from earlier bundles.',
    )
    expect(checks[0].occurrences.map((occurrence) => occurrence.detail)).toEqual([
      'Behaviour, Scope since R1',
      'New in R2',
    ])
  })

  it('history-unavailable appears with source labels and no occurrences', () => {
    const checks = buildGenerateChecks(inputWith({ historyUnavailableSourceLabels: ['mSCP', 'ASD ISM'] }))
    expect(checks).toEqual([
      {
        id: 'history-unavailable',
        severity: 'info',
        message: 'Release history could not be loaded for mSCP, ASD ISM, so release checks were skipped for their rules.',
        occurrences: [],
      },
    ])
  })

  it('checks with no occurrences are omitted; an empty input gives []', () => {
    expect(buildGenerateChecks(EMPTY_INPUT)).toEqual([])
  })

  it('orders warnings, then notes, then catalogue order; occurrences by upstream id', () => {
    const checks = buildGenerateChecks({
      needsValue: [{ id: 'mscp.x', title: 'X', reason: 'r' }],
      cannotGenerate: [{ id: 'mscp.y', title: 'Y', reason: 'r' }],
      noMacosVersion: [{ id: 'mscp.w', title: 'W' }],
      includedForAllVersions: [{ id: 'mscp.z', title: 'Z' }],
      leftOutAsSystem: [{ id: 'mscp.s', title: 'S' }],
      includedAsSystem: [{ id: 'mscp.t', title: 'T' }],
      skippedCustomChanges: [{ ruleId: 'mscp.x', title: 'X', skipped: [{ overlayId: 'o', message: 'm' }] }],
      customChanges: [
        { ruleId: 'asd_ism.b.1', title: 'B', result: { kind: 'unknown', release: 'v1' } },
        { ruleId: 'mscp.a', title: 'A', result: { kind: 'unknown', release: 'v1' } },
        { ruleId: 'mscp.c', title: 'C', result: { kind: 'compared', status: { kind: 'unchanged' }, releaseLabel: 'R' } },
      ],
      newestReleaseChanges: [{ ruleId: 'mscp.x', title: 'X', change: { kind: 'added', currentLabel: 'R' } }],
      historyUnavailableSourceLabels: ['S'],
    })
    expect(checks.map((check) => check.id)).toEqual([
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
    ])
    const outdated = checks.find((check) => check.id === 'custom-changes-outdated')
    expect(outdated?.occurrences.map((occurrence) => occurrence.ruleId)).toEqual(['mscp.a', 'asd_ism.b.1'])
  })
})

describe('newestReleaseChange', () => {
  it('reports behaviour and scope changes with the previous label', () => {
    const history = historyWith([fingerprints(), fingerprints({ behaviour: 'b2', scope: 's2' })])
    expect(newestReleaseChange(history, 'mscp.rule.a')).toEqual({
      kind: 'changed',
      kinds: ['behaviour', 'scope'],
      previousLabel: 'Release 0',
    })
  })

  it('ignores wording-only and references-only changes', () => {
    const history = historyWith([fingerprints(), fingerprints({ wording: 'w2', references: 'r2' })])
    expect(newestReleaseChange(history, 'mscp.rule.a')).toBeNull()
  })

  it('reports a rule new in the current release', () => {
    const history = historyWith([null, fingerprints()])
    expect(newestReleaseChange(history, 'mscp.rule.a')).toEqual({ kind: 'added', currentLabel: 'Release 1' })
  })

  it('is null for a single-release source, an absent rule, or a rule gone from the current release', () => {
    expect(newestReleaseChange(historyWith([fingerprints()]), 'mscp.rule.a')).toBeNull()
    expect(newestReleaseChange(historyWith([fingerprints(), fingerprints({ scope: 's2' })]), 'mscp.missing')).toBeNull()
    expect(newestReleaseChange(historyWith([fingerprints(), null]), 'mscp.rule.a')).toBeNull()
  })
})
