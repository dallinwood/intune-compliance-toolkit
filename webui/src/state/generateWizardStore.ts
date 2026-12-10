import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { GenerateOutput, GeneratePlatformId } from '../logic/generate/platforms'
import type { RuleOverride } from '../logic/generate/scope'
import {
  DEFAULT_WIZARD_CHOICES,
  chooseMode,
  choosePlatform,
  normalizeChoices,
  setIncludeAllVersions,
  setIncludeUserSettings,
  setLinkedGroupEnabled,
  setRuleOverride,
  toggleBenchmark,
  toggleFramework,
  toggleOutput,
  type NormalizeContext,
  type WizardChoices,
  type WizardStep,
} from '../logic/generate/wizardState'

export interface GenerateWizardState extends WizardChoices {
  setStep: (step: WizardStep) => void
  toggleOutput: (output: GenerateOutput) => void
  choosePlatform: (platform: GeneratePlatformId | null) => void
  chooseMode: (mode: WizardChoices['mode']) => void
  toggleFramework: (sourceName: string, frameworkBenchmarks: readonly string[]) => void
  toggleBenchmark: (benchmark: string) => void
  setFollowRelated: (followRelated: boolean) => void
  setLinkedGroupEnabled: (groupKey: string, enabled: boolean) => void
  setRuleOverride: (ruleId: string, override: RuleOverride | null) => void
  setIncludeAllVersions: (ruleId: string, include: boolean) => void
  setIncludeUserSettings: (ruleId: string, include: boolean) => void
  setValuesFilter: (valuesFilter: WizardChoices['valuesFilter']) => void
  setRemediationPackaging: (remediationPackaging: WizardChoices['remediationPackaging']) => void
  normalize: (context: NormalizeContext) => void
}

export const useGenerateWizardStore = create<GenerateWizardState>()(
  persist(
    (set) => ({
      ...DEFAULT_WIZARD_CHOICES,
      setStep: (step) => set({ step }),
      toggleOutput: (output) => set((state) => toggleOutput(state, output)),
      choosePlatform: (platform) => set((state) => choosePlatform(state, platform)),
      chooseMode: (mode) => set((state) => chooseMode(state, mode)),
      toggleFramework: (sourceName, frameworkBenchmarks) => set((state) => toggleFramework(state, sourceName, frameworkBenchmarks)),
      toggleBenchmark: (benchmark) => set((state) => toggleBenchmark(state, benchmark)),
      setFollowRelated: (followRelated) => set({ followRelated }),
      setLinkedGroupEnabled: (groupKey, enabled) => set((state) => setLinkedGroupEnabled(state, groupKey, enabled)),
      setRuleOverride: (ruleId, override) => set((state) => setRuleOverride(state, ruleId, override)),
      setIncludeAllVersions: (ruleId, include) => set((state) => setIncludeAllVersions(state, ruleId, include)),
      setIncludeUserSettings: (ruleId, include) => set((state) => setIncludeUserSettings(state, ruleId, include)),
      setValuesFilter: (valuesFilter) => set({ valuesFilter }),
      setRemediationPackaging: (remediationPackaging) => set({ remediationPackaging }),
      // normalizeChoices returns the same object when nothing changed, which
      // zustand treats as no update.
      normalize: (context) => set((state) => normalizeChoices(state, context)),
    }),
    {
      name: 'intune-toolkit:generate-wizard',
      version: 3,
      // Version 1 chose benchmarks only; version 2 had no includeAllVersionsRuleIds. Nothing to rewrite: the
      // default merge supplies the missing fields and normalizeChoices turns the benchmarks into frameworks
      // once the library has loaded.
      migrate: (persistedState) => persistedState as GenerateWizardState,
      storage: createJSONStorage(() => localStorage),
    },
  ),
)
