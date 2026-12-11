import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { GenerateOutput, GeneratePlatformId } from '../logic/generate/platforms'
import type { RuleOverride } from '../logic/generate/scope'
import { rulePlatformKey } from '../logic/platformGroups'
import {
  DEFAULT_WIZARD_CHOICES,
  chooseMode,
  normalizeChoices,
  setIncludeAllVersions,
  setIncludeUserSettings,
  setLinkedGroupEnabled,
  setRuleOverride,
  toggleBenchmark,
  toggleFramework,
  toggleOutput,
  togglePlatform,
  type NormalizeContext,
  type WizardChoices,
  type WizardStep,
} from '../logic/generate/wizardState'

export interface GenerateWizardState extends WizardChoices {
  setStep: (step: WizardStep) => void
  toggleOutput: (output: GenerateOutput) => void
  togglePlatform: (platformId: GeneratePlatformId) => void
  chooseMode: (mode: WizardChoices['mode']) => void
  toggleFramework: (sourceName: string, frameworkBenchmarks: readonly string[]) => void
  toggleBenchmark: (benchmark: string) => void
  setFollowRelated: (followRelated: boolean) => void
  setLinkedGroupEnabled: (groupKey: string, enabled: boolean) => void
  setRuleOverride: (key: string, override: RuleOverride | null) => void
  setIncludeAllVersions: (key: string, include: boolean) => void
  setIncludeUserSettings: (key: string, include: boolean) => void
  setValuesFilter: (valuesFilter: WizardChoices['valuesFilter']) => void
  setRemediationPackaging: (remediationPackaging: WizardChoices['remediationPackaging']) => void
  normalize: (context: NormalizeContext) => void
}

interface PersistedWizardStateBeforePlatformSet {
  platform?: GeneratePlatformId | null
  ruleOverrides?: Record<string, RuleOverride>
  includeAllVersionsRuleIds?: string[]
  includeUserSettingRuleIds?: string[]
}

// Version 4 chose a set of platforms and keyed each rule choice by rulePlatformKey. A version 3 choice
// belonged to the one chosen platform; with none chosen its bare-keyed choices belong to no platform.
export function migratePersistedWizardState(persistedState: unknown, version: number): GenerateWizardState {
  if (version >= 4) return persistedState as GenerateWizardState
  const { platform, ...rest } = persistedState as PersistedWizardStateBeforePlatformSet
  const keyForPlatform = (ruleId: string) => (platform == null ? null : rulePlatformKey(ruleId, platform))
  const keyedList = (ruleIds: string[] = []) => ruleIds.flatMap((ruleId) => keyForPlatform(ruleId) ?? [])
  const keyedOverrides = Object.entries(rest.ruleOverrides ?? {}).flatMap(([ruleId, override]) => {
    const key = keyForPlatform(ruleId)
    return key === null ? [] : [[key, override] as const]
  })
  return {
    ...rest,
    platforms: platform == null ? [] : [platform],
    ruleOverrides: Object.fromEntries(keyedOverrides),
    includeAllVersionsRuleIds: keyedList(rest.includeAllVersionsRuleIds),
    includeUserSettingRuleIds: keyedList(rest.includeUserSettingRuleIds),
  } as GenerateWizardState
}

export const useGenerateWizardStore = create<GenerateWizardState>()(
  persist(
    (set) => ({
      ...DEFAULT_WIZARD_CHOICES,
      setStep: (step) => set({ step }),
      toggleOutput: (output) => set((state) => toggleOutput(state, output)),
      togglePlatform: (platformId) => set((state) => togglePlatform(state, platformId)),
      chooseMode: (mode) => set((state) => chooseMode(state, mode)),
      toggleFramework: (sourceName, frameworkBenchmarks) => set((state) => toggleFramework(state, sourceName, frameworkBenchmarks)),
      toggleBenchmark: (benchmark) => set((state) => toggleBenchmark(state, benchmark)),
      setFollowRelated: (followRelated) => set({ followRelated }),
      setLinkedGroupEnabled: (groupKey, enabled) => set((state) => setLinkedGroupEnabled(state, groupKey, enabled)),
      setRuleOverride: (key, override) => set((state) => setRuleOverride(state, key, override)),
      setIncludeAllVersions: (key, include) => set((state) => setIncludeAllVersions(state, key, include)),
      setIncludeUserSettings: (key, include) => set((state) => setIncludeUserSettings(state, key, include)),
      setValuesFilter: (valuesFilter) => set({ valuesFilter }),
      setRemediationPackaging: (remediationPackaging) => set({ remediationPackaging }),
      // normalizeChoices returns the same object when nothing changed, which
      // zustand treats as no update.
      normalize: (context) => set((state) => normalizeChoices(state, context)),
    }),
    {
      name: 'intune-toolkit:generate-wizard',
      version: 4,
      // Versions 1 and 2 need nothing rewritten: the default merge supplies the missing fields and
      // normalizeChoices turns round-1 benchmarks into frameworks once the library has loaded.
      migrate: migratePersistedWizardState,
      storage: createJSONStorage(() => localStorage),
    },
  ),
)
