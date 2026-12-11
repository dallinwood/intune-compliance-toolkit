import { describe, expect, it } from 'vitest'
import type { GenerateCheck } from '../generateChecks'
import { SYSTEM_USER_SETTINGS_REASON } from '../powershellPlan'
import type { CannotGenerateNote, DownloadPlan, PlatformRun } from './downloadPlan'
import type { GeneratableRule } from '../chunking'
import type { PlatformGroup } from '../platformGroups'
import {
  cannotGenerateRuleIds,
  generatedCountByOutput,
  generatesMacosCompliance,
  matchesReviewFilter,
  mergedRuleNotes,
  notInDownloadCounts,
  reviewRowOf,
  type PlatformOutcome,
  type ReviewRow,
} from './reviewRows'
import { rulesWithWarningIds, type RuleNote } from './ruleNotes'
import type { ScopedRule, ScopedRulePlatform } from './scope'

const LABELS: Record<string, string> = { macos: 'macOS', windows: 'Windows' }
const labelOf = (platformId: string) => LABELS[platformId] ?? platformId

const NO_VERSION_MESSAGE = "mSCP doesn't list which macOS versions this rule applies to, so it's left out of the download."
const NO_VERSION_REASON = "Left out: mSCP doesn't list which macOS versions this rule applies to."

function scopedRule(ruleId: string, platforms: ScopedRulePlatform[]): ScopedRule {
  return {
    ruleId,
    placement: 'primary',
    groupKey: 'cis',
    groupKeys: ['cis'],
    viaRelated: false,
    isSeed: true,
    supports: [],
    platforms,
    outputs: [...new Set(platforms.flatMap((platformEntry) => platformEntry.outputs))],
    included: platforms.some((platformEntry) => platformEntry.included),
  }
}

function onPlatform(platformId: string, included = true): ScopedRulePlatform {
  return { platformId, outputs: ['compliance'], included }
}

function rejection(ruleId: string, includeChoice: CannotGenerateNote['includeChoice'], reason = 'No check'): CannotGenerateNote {
  return { id: ruleId, title: ruleId, reason, includeChoice }
}

function outcome(platformId: string, parts: Partial<Omit<PlatformOutcome, 'platformId' | 'label'>> = {}): PlatformOutcome {
  return {
    platformId,
    label: labelOf(platformId),
    generatedRuleIds: new Set(),
    rejectedById: new Map(),
    needsValue: [],
    includedForAllVersions: [],
    includedAsSystem: [],
    ...parts,
  }
}

const releaseCheck: GenerateCheck = {
  id: 'changed-in-newest-release',
  severity: 'info',
  message: 'Changed in the newest release.',
  occurrences: [{ ruleId: 'b1', title: 'b1', detail: null }],
}

describe('mergedRuleNotes', () => {
  const macosOutcome = outcome('macos', { rejectedById: new Map([['b1', rejection('b1', 'all-versions')], ['c1', rejection('c1', 'all-versions')]]) })
  const windowsOutcome = outcome('windows', { includedAsSystem: [{ id: 'b1', title: 'b1' }], generatedRuleIds: new Set(['b1']) })

  it('merges the notes of two platforms into one list, each prefixed with its platform when the row is on both', () => {
    const { byRule } = mergedRuleNotes({ outcomes: [macosOutcome, windowsOutcome], neutralChecks: [releaseCheck], severalPlatformRuleIds: new Set(['b1']) })

    const notes = byRule.get('b1') ?? []
    expect(notes.map((note) => [note.platformId, note.message])).toEqual([
      ['macos', `macOS: ${NO_VERSION_MESSAGE}`],
      ['windows', expect.stringMatching(/^Windows: Evaluated as SYSTEM/)],
      [null, 'Changed in the newest release.'],
    ])
  })

  it("keeps today's text on a row that is on one chosen platform", () => {
    const { byRule } = mergedRuleNotes({ outcomes: [macosOutcome, windowsOutcome], neutralChecks: [], severalPlatformRuleIds: new Set(['b1']) })

    expect(byRule.get('c1')).toEqual<RuleNote[]>([
      { severity: 'warning', message: NO_VERSION_MESSAGE, detail: null, checkId: 'no-macos-version', platformId: 'macos' },
    ])
  })

  it('counts a row with a warning on any one platform among the rules with warnings', () => {
    const windowsOnlyWarning = outcome('windows', { rejectedById: new Map([['d1', rejection('d1', 'user-settings', SYSTEM_USER_SETTINGS_REASON)]]) })
    const { byRule } = mergedRuleNotes({ outcomes: [outcome('macos', { generatedRuleIds: new Set(['d1']) }), windowsOnlyWarning], neutralChecks: [], severalPlatformRuleIds: new Set(['d1']) })

    expect(rulesWithWarningIds(byRule)).toEqual(new Set(['d1']))
  })
})

describe('reviewRowOf', () => {
  it('prefixes each left-out reason with its platform when the row is on several platforms', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('b1', [onPlatform('macos'), onPlatform('windows')]),
      outcomes: [
        outcome('macos', { rejectedById: new Map([['b1', rejection('b1', 'all-versions')]]) }),
        outcome('windows', { rejectedById: new Map([['b1', rejection('b1', 'user-settings', SYSTEM_USER_SETTINGS_REASON)]]) }),
      ],
      labelOf,
      ruleOverrides: {},
    })

    expect(row.leftOutReasons).toEqual([`macOS: ${NO_VERSION_REASON}`, `Windows: Left out: ${SYSTEM_USER_SETTINGS_REASON}`])
    expect(row.platforms.map((platformEntry) => platformEntry.includeChoice)).toEqual(['all-versions', 'user-settings'])
  })

  it("keeps today's left-out text on a row on one platform", () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('c1', [onPlatform('macos')]),
      outcomes: [outcome('macos', { rejectedById: new Map([['c1', rejection('c1', 'all-versions')]]) }), outcome('windows')],
      labelOf,
      ruleOverrides: {},
    })

    expect(row.leftOutReasons).toEqual([NO_VERSION_REASON])
    expect(row.notInDownload).toBe(true)
  })

  it('does not mark a rule left out on macOS and built on Windows as not in the download', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('b1', [onPlatform('macos', false), onPlatform('windows')]),
      outcomes: [outcome('macos'), outcome('windows', { generatedRuleIds: new Set(['b1']) })],
      labelOf,
      ruleOverrides: { 'macos:b1': 'exclude' },
    })

    expect(row.notInDownload).toBe(false)
    expect(row.platforms.map((platformEntry) => [platformEntry.platformId, platformEntry.removedByYou, platformEntry.inDownload])).toEqual([
      ['macos', true, false],
      ['windows', false, true],
    ])
  })

  it('does not mark a rule rejected on macOS and built on Windows as not in the download', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('b1', [onPlatform('macos'), onPlatform('windows')]),
      outcomes: [
        outcome('macos', { rejectedById: new Map([['b1', rejection('b1', 'all-versions')]]) }),
        outcome('windows', { generatedRuleIds: new Set(['b1']) }),
      ],
      labelOf,
      ruleOverrides: {},
    })

    expect(row.notInDownload).toBe(false)
    expect(cannotGenerateRuleIds([row])).toEqual(new Set())
  })

  it('marks a rule included somewhere but built nowhere as not in the download', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('b1', [onPlatform('macos'), onPlatform('windows')]),
      outcomes: [
        outcome('macos', { rejectedById: new Map([['b1', rejection('b1', null)]]) }),
        outcome('windows', { rejectedById: new Map([['b1', rejection('b1', null)]]) }),
      ],
      labelOf,
      ruleOverrides: {},
    })

    expect(row.notInDownload).toBe(true)
    expect(cannotGenerateRuleIds([row])).toEqual(new Set(['b1']))
  })

  it('is never not in the download while the rules are still loading', () => {
    const row = reviewRowOf({ scopedRule: scopedRule('b1', [onPlatform('macos')]), outcomes: null, labelOf, ruleOverrides: {} })

    expect(row.notInDownload).toBe(false)
    expect(row.platforms[0].inDownload).toBe(true)
  })

  it('lists a seed no output can build as not in the download on the platforms it is on', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('u1', []),
      outcomes: [outcome('macos')],
      labelOf,
      ruleOverrides: {},
      unsupported: { reason: 'No generator yet', platformIds: ['windows'] },
    })

    expect(row.leftOutReasons).toEqual(["Can't be generated: No generator yet"])
    expect(row.platformIds).toEqual(['windows'])
    expect(row.notInDownload).toBe(true)
  })
})

describe('notInDownloadCounts', () => {
  it('counts each row once, by its first reason, even when its platforms differ', () => {
    const row = reviewRowOf({
      scopedRule: scopedRule('b1', [onPlatform('macos'), onPlatform('windows')]),
      outcomes: [
        outcome('macos', { rejectedById: new Map([['b1', rejection('b1', 'all-versions')]]) }),
        outcome('windows', { rejectedById: new Map([['b1', rejection('b1', 'user-settings', SYSTEM_USER_SETTINGS_REASON)]]) }),
      ],
      labelOf,
      ruleOverrides: {},
    })

    expect(notInDownloadCounts([row], new Set())).toEqual({ needsValue: 0, noMacosVersion: 1, runAsSystem: 0, cannotGenerate: 0, couldNotLoad: 0 })
  })
})

describe('matchesReviewFilter', () => {
  const warningNote: RuleNote = { severity: 'warning', message: 'w', detail: null, checkId: 'no-macos-version', platformId: 'macos' }
  const macosRowWithWarning: Pick<ReviewRow, 'platformIds' | 'notInDownload'> & { notes: RuleNote[] } = {
    platformIds: ['macos'],
    notInDownload: false,
    notes: [warningNote],
  }

  it('matches only when both the notes filter and the platform filter match', () => {
    expect(matchesReviewFilter(macosRowWithWarning, 'warnings', 'macos')).toBe(true)
    expect(matchesReviewFilter(macosRowWithWarning, 'warnings', 'windows')).toBe(false)
    expect(matchesReviewFilter(macosRowWithWarning, 'notes', 'macos')).toBe(false)
    expect(matchesReviewFilter(macosRowWithWarning, 'all', 'all')).toBe(true)
    expect(matchesReviewFilter(macosRowWithWarning, 'not-in-download', 'all')).toBe(false)
  })
})

describe('summaries over the platform runs', () => {
  function run(intunePlatform: PlatformGroup['intunePlatform'], generatableByOutput: Partial<Record<'compliance' | 'remediation', string[]>>): PlatformRun {
    const plan = {
      byOutput: Object.entries(generatableByOutput).map(([output, ruleIds]) => ({
        output,
        generatable: ruleIds.map((ruleId) => ({ id: ruleId }) as GeneratableRule),
        cannotGenerate: [],
      })),
    } as unknown as DownloadPlan
    return { group: { id: intunePlatform, label: intunePlatform, intunePlatform } as PlatformGroup, context: {} as PlatformRun['context'], plan }
  }

  it('shows the macOS compliance guide only when a macOS run generates compliance rules', () => {
    expect(generatesMacosCompliance([run('windows', { compliance: ['w1'] }), run('macos', { compliance: ['m1'] })])).toBe(true)
    expect(generatesMacosCompliance([run('windows', { compliance: ['w1'] }), run('macos', { compliance: [] })])).toBe(false)
    expect(generatesMacosCompliance([])).toBe(false)
  })

  it('adds up what every run generates per chosen output', () => {
    const runs = [run('windows', { compliance: ['w1', 'w2'], remediation: ['w1'] }), run('macos', { compliance: ['m1'] })]

    expect(generatedCountByOutput(runs, ['compliance', 'remediation'])).toEqual([
      { output: 'compliance', count: 3 },
      { output: 'remediation', count: 1 },
    ])
  })
})
