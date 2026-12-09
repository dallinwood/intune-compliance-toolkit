import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { GenerateOutput, GeneratePlatformId } from '../logic/generate/platforms'
import type { RuleOverride } from '../logic/generate/scope'
import {
  DEFAULT_WIZARD_CHOICES,
  chooseMode,
  choosePlatform,
  normalizeChoices,
  setLinkedGroupEnabled,
  setRuleOverride,
  startFromSelection,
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
  setValuesFilter: (valuesFilter: WizardChoices['valuesFilter']) => void
  startFromSelection: () => void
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
      setValuesFilter: (valuesFilter) => set({ valuesFilter }),
      startFromSelection: () => set((state) => startFromSelection(state)),
      // normalizeChoices returns the same object when nothing changed, which
      // zustand treats as no update.
      normalize: (context) => set((state) => normalizeChoices(state, context)),
    }),
    {
      name: 'intune-toolkit:generate-wizard',
      version: 2,
      // Version 1 chose benchmarks only. Nothing to rewrite: the default merge supplies empty frameworks and
      // normalizeChoices turns the benchmarks into frameworks once the library has loaded.
      migrate: (persistedState) => persistedState as GenerateWizardState,
      storage: createJSONStorage(() => localStorage),
    },
  ),
)
