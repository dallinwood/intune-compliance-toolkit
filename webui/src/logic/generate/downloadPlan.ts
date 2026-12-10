// Turns the Generate wizard's resolved scope into what each output can generate, what needs a
// value, what is left to manual attestation, and the zip's files.
// Design: docs/superpowers/specs/2026-12-08-generate-wizard-design.md, "Download".

import type { Rule } from '../../types/library'
import { sharedReportFiles } from '../bundleFiles'
import { compareText } from '../catalogIndex'
import type { GeneratableRule, ManualAttestationEntry } from '../chunking'
import { isNoVersionProblem } from '../checkPlan'
import { SYSTEM_USER_SETTINGS_REASON } from '../powershellPlan'
import { displayWithOdvs } from '../odv'
import { upstreamRuleId } from '../ruleDisplay'
import { createSelectionEntry, type SelectionMap } from '../selectionEntry'
import { buildSupportingChecksMarkdown, type SupportingCheckReportEntry } from '../supportingChecksReport'
import type { BundleFile } from '../zipBundle'
import type { GenerateOutput, GeneratePlatformId } from './platforms'
import { generatorFor, type GeneratorContext } from './registry'
import type { ScopedRule, ScopeResult } from './scope'

export interface DownloadPlanInput {
  scope: ScopeResult
  outputs: readonly GenerateOutput[]
  platform: GeneratePlatformId
  rulesById: ReadonlyMap<string, Rule>
  anchorRulesById: ReadonlyMap<string, Rule>
  selections: SelectionMap
  context: GeneratorContext
}

export interface DownloadPlanRuleNote {
  id: string
  title: string
  reason: string
}

export interface CannotGenerateNote extends DownloadPlanRuleNote {
  // What the user may do to include it anyway: when the only obstacle is that mSCP lists no macOS version, include it
  // for all versions; when it runs as SYSTEM on the signed-in user's settings, include it as is. Null when nothing helps.
  includeChoice: IncludeChoice | null
}

export type IncludeChoice = 'all-versions' | 'user-settings'

function includeChoiceFor(reason: string): IncludeChoice | null {
  if (isNoVersionProblem(reason)) return 'all-versions'
  return reason === SYSTEM_USER_SETTINGS_REASON ? 'user-settings' : null
}

export interface DownloadPlanOutput {
  output: GenerateOutput
  generatable: GeneratableRule[]
  cannotGenerate: CannotGenerateNote[]
}

export interface DownloadPlan {
  platform: GeneratePlatformId
  byOutput: DownloadPlanOutput[]
  needsValue: DownloadPlanRuleNote[]
  manual: ManualAttestationEntry[]
  // Generated rules that run their default check on every macOS version because the user included them.
  includedForAllVersions: { id: string; title: string }[]
  // Generated Windows rules on the signed-in user's settings, which the user included although they run as SYSTEM.
  includedAsSystem: { id: string; title: string }[]
  supportingChecksMarkdown: string | null
  // Distinct rules that at least one output generates.
  ruleCount: number
}

function selectionFor(rule: Rule, selections: SelectionMap) {
  // classify never reads the ref's path; only the stored organisation values matter.
  return selections[rule.id] ?? createSelectionEntry({ id: rule.id, path: '' })
}

function reportEntry(scopedRule: ScopedRule, title: string): SupportingCheckReportEntry {
  return {
    ruleId: scopedRule.ruleId,
    title,
    supports: scopedRule.supports,
    depth: scopedRule.supports.length === 0 ? 0 : Math.min(...scopedRule.supports.map((supportedControl) => supportedControl.path.length)),
  }
}

function manualEntries(input: DownloadPlanInput, generatableScopedRules: readonly ScopedRule[]): ManualAttestationEntry[] {
  const anchorGenerator = input.outputs.map((output) => generatorFor(output, input.platform)).find((generator) => generator !== null)
  if (anchorGenerator === undefined || anchorGenerator === null) return []

  return input.scope.anchorIds.flatMap((anchorId) => {
    const anchorRule = input.anchorRulesById.get(anchorId)
    if (anchorRule === undefined) return []
    const classification = anchorGenerator.classify(anchorRule, selectionFor(anchorRule, input.selections), input.context)
    if (classification.kind !== 'manual') return []
    const supporterIds = generatableScopedRules
      .filter((scopedRule) => scopedRule.supports.some((supportedControl) => supportedControl.controlId === anchorId))
      .map((scopedRule) => scopedRule.ruleId)
      .sort((left, right) => compareText(upstreamRuleId(left), upstreamRuleId(right)))
    // A manual control nothing generated covers is not worth attesting here, so it is not listed at all.
    if (supporterIds.length === 0) return []
    return [{ ...classification.entry, automatedSupportRuleIds: supporterIds }]
  })
}

export function planDownload(input: DownloadPlanInput): DownloadPlan {
  const scopedRules = [...input.scope.primary, ...input.scope.linked]
  const byOutput = new Map<GenerateOutput, DownloadPlanOutput>(
    input.outputs.map((output) => [output, { output, generatable: [], cannotGenerate: [] }]),
  )
  const needsValue: DownloadPlanRuleNote[] = []
  const generatableByRuleId = new Map<string, GeneratableRule>()

  for (const scopedRule of scopedRules.filter((candidate) => candidate.included)) {
    const rule = input.rulesById.get(scopedRule.ruleId)
    if (rule === undefined) continue
    const selection = selectionFor(rule, input.selections)
    for (const output of scopedRule.outputs) {
      const generator = generatorFor(output, input.platform)
      const outputPlan = byOutput.get(output)
      if (generator === null || outputPlan === undefined) continue
      const classification = generator.classify(rule, selection, input.context)
      if (classification.kind === 'generatable') {
        outputPlan.generatable.push(classification.rule)
        generatableByRuleId.set(scopedRule.ruleId, classification.rule)
      } else if (classification.kind === 'manual') {
        const { id, title, reason } = classification.entry
        outputPlan.cannotGenerate.push({ id, title, reason, includeChoice: includeChoiceFor(reason) })
      } else {
        const { id, title, reason } = classification.entry
        needsValue.push({ id, title, reason })
        break
      }
    }
  }

  const generatableScopedRules = scopedRules.filter((scopedRule) => scopedRule.included && generatableByRuleId.has(scopedRule.ruleId))
  // A seed is in the run for its own sake, so it is never reported as a supporting check, even when it also supports an anchor.
  const isSupportingCheck = (scopedRule: ScopedRule) => !scopedRule.isSeed && scopedRule.supports.length > 0
  const includedEntries = generatableScopedRules
    .filter(isSupportingCheck)
    .map((scopedRule) => reportEntry(scopedRule, generatableByRuleId.get(scopedRule.ruleId)?.title ?? scopedRule.ruleId))
  const excludedEntries = scopedRules
    .filter((scopedRule) => !scopedRule.included && isSupportingCheck(scopedRule))
    .map((scopedRule) => {
      const rule = input.rulesById.get(scopedRule.ruleId)
      return reportEntry(scopedRule, displayWithOdvs(rule?.title ?? scopedRule.ruleId, {}))
    })

  return {
    platform: input.platform,
    byOutput: [...byOutput.values()],
    needsValue,
    manual: manualEntries(input, generatableScopedRules),
    includedForAllVersions: [...generatableByRuleId.values()]
      .filter((rule) => rule.plan.kind === 'shell' && rule.plan.assumesAllVersions)
      .map(({ id, title }) => ({ id, title })),
    includedAsSystem: [...generatableByRuleId.values()]
      .filter((rule) => rule.plan.kind === 'powershell' && rule.plan.touchesUserSettings)
      .map(({ id, title }) => ({ id, title })),
    supportingChecksMarkdown:
      includedEntries.length === 0 ? null : buildSupportingChecksMarkdown(includedEntries, excludedEntries, upstreamRuleId),
    ruleCount: generatableByRuleId.size,
  }
}

export function downloadFiles(plan: DownloadPlan, context: GeneratorContext): BundleFile[] {
  const outputFiles = plan.byOutput.flatMap(({ output, generatable }) => {
    const generator = generatorFor(output, plan.platform)
    return generator === null || generatable.length === 0 ? [] : generator.buildFiles(generatable, context)
  })
  return [...outputFiles, ...sharedReportFiles(plan.manual, context.sources, plan.supportingChecksMarkdown)]
}
