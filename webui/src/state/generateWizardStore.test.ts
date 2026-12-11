import { describe, expect, it } from 'vitest'
import { useGenerateWizardStore } from './generateWizardStore'

function migrate(persistedState: unknown, version: number) {
  const migrateOption = useGenerateWizardStore.persist.getOptions().migrate
  if (migrateOption === undefined) throw new Error('The wizard store has no migrate function.')
  return migrateOption(persistedState, version) as Record<string, unknown>
}

describe('generate wizard store migration', () => {
  it('turns a version 3 platform into a platform set and re-keys every rule choice under it', () => {
    const migrated = migrate(
      {
        step: 'review',
        platform: 'macos',
        ruleOverrides: { r1: 'exclude' },
        includeAllVersionsRuleIds: ['r2'],
        includeUserSettingRuleIds: ['r3'],
      },
      3,
    )
    expect(migrated.platforms).toEqual(['macos'])
    expect(migrated.ruleOverrides).toEqual({ 'macos:r1': 'exclude' })
    expect(migrated.includeAllVersionsRuleIds).toEqual(['macos:r2'])
    expect(migrated.includeUserSettingRuleIds).toEqual(['macos:r3'])
    expect(migrated.step).toBe('review')
    expect(migrated).not.toHaveProperty('platform')
  })

  it('drops the rule choices of a version 3 state with no platform', () => {
    const migrated = migrate(
      { platform: null, ruleOverrides: { r1: 'exclude' }, includeAllVersionsRuleIds: ['r2'], includeUserSettingRuleIds: ['r3'] },
      3,
    )
    expect(migrated.platforms).toEqual([])
    expect(migrated.ruleOverrides).toEqual({})
    expect(migrated.includeAllVersionsRuleIds).toEqual([])
    expect(migrated.includeUserSettingRuleIds).toEqual([])
  })

  it('leaves a version 4 state as it is', () => {
    const saved = { platforms: ['windows'], ruleOverrides: { 'windows:r1': 'exclude' } }
    expect(migrate(saved, 4)).toBe(saved)
  })
})
