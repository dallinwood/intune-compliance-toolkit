// Windows custom compliance: one PowerShell discovery script and rules JSON per chunk.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goals 7, 9 and 10.

import type { Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { windowsComplianceFiles } from '../bundleFiles'
import { classifyRuleWithPlanner, packChunks, plansOfKind, type ClassificationResult, type GeneratableRule } from '../chunking'
import { canScriptRowFor, type PlatformGroup } from '../platformGroups'
import { planPowerShellRule, withholdUserSettingRule } from '../powershellPlan'
import { generateWindowsDiscoveryScript } from '../scriptGen/windowsDiscovery'
import type { SelectionEntry } from '../selectionEntry'
import type { BundleFile } from '../zipBundle'
import type { Generator, GeneratorContext } from './registry'

export const windowsComplianceGenerator: Generator = {
  output: 'compliance',
  intunePlatform: 'windows',
  canGenerateRow(row: RuleRow, platform: PlatformGroup): boolean {
    return canScriptRowFor(row, platform, 'compliance')
  },
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult {
    return classifyRuleWithPlanner(rule, selection, context.vocabularyIndex, context.platform, (odvValues) =>
      withholdUserSettingRule(planPowerShellRule(rule, context.platform, 'compliance', odvValues, context.sources), rule.id, context.includeUserSettingRuleIds),
    )
  },
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[] {
    const chunks = packChunks(rules, context.vocabularyIndex, {
      scriptFor: (chunkRules) => generateWindowsDiscoveryScript(plansOfKind(chunkRules, 'powershell')),
    })
    return windowsComplianceFiles(chunks, context.platform)
  },
}
