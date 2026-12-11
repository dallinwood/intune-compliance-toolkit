import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_WIZARD_CHOICES,
  chooseMode,
  normalizeChoices,
  setIncludeAllVersions,
  setIncludeUserSettings,
  setRuleOverride,
  outputsStepComplete,
  stepStates,
  toggleBenchmark,
  toggleFramework,
  toggleOutput,
  togglePlatform,
  overridesOnPlatform,
  ruleIdsOnPlatform,
  type NormalizeContext,
  type WizardChoices,
} from './wizardState'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import { setPlatformGroups } from '../platformGroups'
import { committedPlatformGroup, installCommittedPlatformGroups } from '../testPlatformFixtures'

beforeEach(installCommittedPlatformGroups)

function context(overrides: Partial<NormalizeContext> = {}): NormalizeContext {
  return {
    offeredFrameworks: new Set(['mscp', 'asd_ism']),
    offeredBenchmarks: new Set(['e8_ml1', 'cis_lvl1']),
    frameworksByBenchmark: new Map([
      ['e8_ml1', ['asd_ism', 'mscp']],
      ['cis_lvl1', ['mscp']],
    ]),
    scopeRuleKeys: new Set(['macos:mscp.a', 'windows:lockdown.a']),
    linkedGroupKeys: new Set(['asd_ism']),
    selectedCount: 3,
    ...overrides,
  }
}

function choices(overrides: Partial<WizardChoices> = {}): WizardChoices {
  return { ...DEFAULT_WIZARD_CHOICES, ...overrides }
}

describe('wizard state', () => {
  it('prunes unlisted platforms, benchmarks and overrides', () => {
    const before = choices({
      outputs: ['compliance'],
      platforms: ['macos', 'windows', 'linux'],
      frameworks: ['mscp'],
      benchmarks: ['e8_ml1', 'gone'],
      ruleOverrides: { 'macos:mscp.a': 'include', 'macos:lockdown.z': 'exclude' },
      disabledLinkedGroups: ['asd_ism', 'old_group'],
    })
    const after = normalizeChoices(before, context())
    expect(after.platforms).toEqual(['macos', 'windows'])
    expect(after.benchmarks).toEqual(['e8_ml1'])
    expect(after.ruleOverrides).toEqual({ 'macos:mscp.a': 'include' })
    expect(after.disabledLinkedGroups).toEqual(['asd_ism'])
  })

  it('prunes rules included for all macOS versions that left the scope, but not while no output is chosen', () => {
    const before = choices({ outputs: ['compliance'], platforms: ['macos'], includeAllVersionsRuleIds: ['macos:mscp.a', 'macos:mscp.gone'] })
    expect(normalizeChoices(before, context()).includeAllVersionsRuleIds).toEqual(['macos:mscp.a'])

    const withoutOutput = choices({ outputs: [], platforms: ['macos'], includeAllVersionsRuleIds: ['macos:mscp.gone'] })
    expect(normalizeChoices(withoutOutput, context({ scopeRuleKeys: new Set() }))).toBe(withoutOutput)
  })

  it('prunes user-setting rules included anyway that left the scope, but not while no output is chosen', () => {
    const before = choices({ outputs: ['compliance'], platforms: ['windows'], includeUserSettingRuleIds: ['windows:lockdown.a', 'windows:lockdown.gone'] })
    expect(normalizeChoices(before, context()).includeUserSettingRuleIds).toEqual(['windows:lockdown.a'])

    const withoutOutput = choices({ outputs: [], platforms: ['windows'], includeUserSettingRuleIds: ['windows:lockdown.gone'] })
    expect(normalizeChoices(withoutOutput, context({ scopeRuleKeys: new Set() }))).toBe(withoutOutput)
  })

  it('falls back to frameworks mode when the selection is empty', () => {
    const after = normalizeChoices(choices({ mode: 'selected' }), context({ selectedCount: 0 }))
    expect(after.mode).toBe('frameworks')
  })

  it('keeps a listed platform whatever the chosen outputs', () => {
    expect(normalizeChoices(choices({ outputs: [], platforms: ['windows'] }), context()).platforms).toEqual(['windows'])
    setPlatformGroups([committedPlatformGroup('macos'), { ...committedPlatformGroup('windows'), outputs: {} }])
    const withOutputNoPlatformBuilds = choices({ outputs: ['compliance'], platforms: ['windows'] })
    expect(normalizeChoices(withOutputNoPlatformBuilds, context()).platforms).toEqual(['windows'])
  })

  it('keeps the other platform rule choices when one of two platforms is unticked', () => {
    const before = choices({
      outputs: ['compliance'],
      platforms: ['macos', 'windows'],
      ruleOverrides: { 'macos:r1': 'exclude', 'windows:r2': 'exclude' },
      includeAllVersionsRuleIds: ['macos:r1'],
      includeUserSettingRuleIds: ['windows:r2'],
    })
    const afterUntickingMacos = normalizeChoices(
      togglePlatform(before, 'macos'),
      context({ scopeRuleKeys: new Set(['windows:r2']) }),
    )
    expect(afterUntickingMacos.platforms).toEqual(['windows'])
    expect(afterUntickingMacos.ruleOverrides).toEqual({ 'windows:r2': 'exclude' })
    expect(afterUntickingMacos.includeAllVersionsRuleIds).toEqual([])
    expect(afterUntickingMacos.includeUserSettingRuleIds).toEqual(['windows:r2'])
  })

  it('prunes nothing when the last platform or the last output is unticked', () => {
    const base = {
      ruleOverrides: { 'macos:r1': 'exclude' as const },
      includeAllVersionsRuleIds: ['macos:r1'],
    }
    const noPlatform = choices({ ...base, outputs: ['compliance'], platforms: [] })
    expect(normalizeChoices(noPlatform, context({ scopeRuleKeys: new Set() }))).toBe(noPlatform)
    const noOutput = choices({ ...base, outputs: [], platforms: ['macos'] })
    expect(normalizeChoices(noOutput, context({ scopeRuleKeys: new Set() }))).toBe(noOutput)
  })

  it('keeps the rule choices and linked switches of a chosen platform that builds nothing for the chosen outputs', () => {
    const before = choices({
      outputs: ['remediation'],
      platforms: ['macos', 'windows'],
      ruleOverrides: { 'macos:r1': 'exclude', 'windows:r2': 'exclude', 'windows:gone': 'exclude' },
      includeAllVersionsRuleIds: ['macos:r1'],
      disabledLinkedGroups: ['old_group'],
    })
    const after = normalizeChoices(before, context({ scopeRuleKeys: new Set(['windows:r2']) }))
    expect(after.ruleOverrides).toEqual({ 'macos:r1': 'exclude', 'windows:r2': 'exclude' })
    expect(after.includeAllVersionsRuleIds).toEqual(['macos:r1'])
    expect(after.disabledLinkedGroups).toEqual(['old_group'])
  })

  it('toggles platforms in and out, keeping the platforms file order', () => {
    const windowsOnly = choices({ platforms: ['windows'] })
    const both = togglePlatform(windowsOnly, 'macos')
    expect(both.platforms).toEqual(['macos', 'windows'])
    expect(togglePlatform(both, 'windows').platforms).toEqual(['macos'])
    expect(togglePlatform(choices(), 'macos').platforms).toEqual(['macos'])
  })

  it('reads one platform out of rule-platform keys', () => {
    const keys = ['macos:a', 'windows:b', 'macos:c']
    expect(ruleIdsOnPlatform(keys, 'macos')).toEqual(['a', 'c'])
    expect(overridesOnPlatform({ 'macos:a': 'exclude', 'windows:b': 'include' }, 'windows')).toEqual({ b: 'include' })
  })

  it('keeps linked-framework switches and rule overrides while no output is chosen', () => {
    const before = choices({
      outputs: [],
      platforms: ['macos'],
      ruleOverrides: { 'macos:mscp.supporter': 'exclude' },
      disabledLinkedGroups: ['nist_800_53'],
    })
    const emptyScope = context({ scopeRuleKeys: new Set(), linkedGroupKeys: new Set() })

    const after = normalizeChoices(before, emptyScope)

    expect(after.ruleOverrides).toEqual({ 'macos:mscp.supporter': 'exclude' })
    expect(after.disabledLinkedGroups).toEqual(['nist_800_53'])
    expect(after).toBe(before)
  })

  it('drops outputs that have no generator', () => {
    const after = normalizeChoices(choices({ outputs: ['configuration', 'compliance'] }), context())
    expect(after.outputs).toEqual(['compliance'])
  })

  it('is idempotent and keeps the same reference when nothing changes', () => {
    const messy = choices({ outputs: ['configuration', 'compliance'], platforms: ['windows'], frameworks: ['gone_framework'], benchmarks: ['gone'] })
    const once = normalizeChoices(messy, context())
    const twice = normalizeChoices(once, context())
    expect(twice).toBe(once)
    expect(once).not.toBe(messy)
  })

  it('is idempotent after migrating round-1 benchmarks', () => {
    const once = normalizeChoices(choices({ benchmarks: ['e8_ml1'] }), context())
    expect(normalizeChoices(once, context())).toBe(once)
  })

  it('migrates round-1 benchmarks to their frameworks', () => {
    const after = normalizeChoices(choices({ benchmarks: ['e8_ml1', 'cis_lvl1'] }), context())
    expect(after.frameworks).toEqual(['asd_ism', 'mscp'])
    expect(after.benchmarks).toEqual(['e8_ml1', 'cis_lvl1'])
  })

  it('drops benchmarks whose framework is not chosen', () => {
    const after = normalizeChoices(choices({ frameworks: ['asd_ism'], benchmarks: ['e8_ml1', 'cis_lvl1'] }), context())
    expect(after.frameworks).toEqual(['asd_ism'])
    expect(after.benchmarks).toEqual(['e8_ml1'])
  })

  it('drops frameworks that are not offered', () => {
    const after = normalizeChoices(choices({ frameworks: ['mscp', 'nist_800_53'] }), context())
    expect(after.frameworks).toEqual(['mscp'])
  })

  it('dropping a framework drops its benchmarks', () => {
    const before = choices({ frameworks: ['mscp', 'asd_ism'], benchmarks: ['cis_lvl1', 'e8_ml1'] })
    const after = toggleFramework(before, 'mscp', ['cis_lvl1', 'e8_ml1'])
    expect(after.frameworks).toEqual(['asd_ism'])
    expect(after.benchmarks).toEqual([])
    expect(toggleFramework(after, 'mscp', ['cis_lvl1']).frameworks).toEqual(['asd_ism', 'mscp'])
  })

  it('includes a rule for all macOS versions once and leaves it out again', () => {
    expect(DEFAULT_WIZARD_CHOICES.includeAllVersionsRuleIds).toEqual([])
    const included = setIncludeAllVersions(setIncludeAllVersions(choices(), 'mscp.a', true), 'mscp.a', true)
    expect(included.includeAllVersionsRuleIds).toEqual(['mscp.a'])
    expect(setIncludeAllVersions(included, 'mscp.a', false).includeAllVersionsRuleIds).toEqual([])
  })

  it('includes a user-setting rule anyway once and leaves it out again', () => {
    expect(DEFAULT_WIZARD_CHOICES.includeUserSettingRuleIds).toEqual([])
    const included = setIncludeUserSettings(setIncludeUserSettings(choices(), 'lockdown.a', true), 'lockdown.a', true)
    expect(included.includeUserSettingRuleIds).toEqual(['lockdown.a'])
    expect(setIncludeUserSettings(included, 'lockdown.a', false).includeUserSettingRuleIds).toEqual([])
  })

  it('setRuleOverride(null) removes the override', () => {
    const withOverride = setRuleOverride(choices(), 'mscp.a', 'exclude')
    expect(withOverride.ruleOverrides).toEqual({ 'mscp.a': 'exclude' })
    expect(setRuleOverride(withOverride, 'mscp.a', null).ruleOverrides).toEqual({})
  })

  it('toggles outputs, benchmarks and mode', () => {
    expect(toggleOutput(choices(), 'compliance').outputs).toEqual(['compliance'])
    expect(toggleOutput(choices({ outputs: ['compliance'] }), 'compliance').outputs).toEqual([])
    expect(toggleBenchmark(choices(), 'e8_ml1').benchmarks).toEqual(['e8_ml1'])
    expect(toggleBenchmark(choices({ benchmarks: ['e8_ml1'] }), 'e8_ml1').benchmarks).toEqual([])
    expect(chooseMode(choices(), 'selected').mode).toBe('selected')
  })

  it('marks earlier steps done and later steps available when complete', () => {
    const states = stepStates(['outputs', 'cover', 'values', 'review'], 'values', { outputsChosen: true, coverageHasRules: true })
    expect(states).toEqual({ outputs: 'done', cover: 'done', values: 'current', review: 'available' })
  })

  it('locks later steps when an earlier step is incomplete', () => {
    const noOutputs = stepStates(['outputs', 'cover', 'review'], 'outputs', { outputsChosen: false, coverageHasRules: true })
    expect(noOutputs).toMatchObject({ outputs: 'current', cover: 'locked', review: 'locked' })
    const noRules = stepStates(['outputs', 'cover', 'review'], 'cover', { outputsChosen: true, coverageHasRules: false })
    expect(noRules).toMatchObject({ outputs: 'done', cover: 'current', review: 'locked' })
    const outputsDone = stepStates(['outputs', 'cover', 'review'], 'outputs', { outputsChosen: true, coverageHasRules: true })
    expect(outputsDone).toMatchObject({ cover: 'available', review: 'available' })
  })

  it('keeps step 2 locked until a platform and a supported output are chosen', () => {
    const lockedFor = (outputs: GenerateOutput[], platforms: GeneratePlatformId[]) =>
      stepStates(['outputs', 'cover', 'review'], 'outputs', { outputsChosen: outputsStepComplete(outputs, platforms), coverageHasRules: true }).cover
    expect(lockedFor(['compliance'], [])).toBe('locked')
    expect(lockedFor([], ['macos'])).toBe('locked')
    expect(lockedFor(['remediation'], ['macos'])).toBe('locked')
    expect(lockedFor(['compliance', 'remediation'], ['macos'])).toBe('locked')
    expect(lockedFor(['compliance', 'remediation'], ['macos', 'windows'])).toBe('available')
    expect(lockedFor(['compliance'], ['macos'])).toBe('available')
  })

  it('does not let the values step gate the review', () => {
    const states = stepStates(['outputs', 'cover', 'values', 'review'], 'cover', { outputsChosen: true, coverageHasRules: true })
    expect(states).toMatchObject({ values: 'available', review: 'available' })
  })
})
