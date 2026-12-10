import type { Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { complianceChunkFiles } from '../bundleFiles'
import { classifyRule, packChunks, type ClassificationResult, type GeneratableRule } from '../chunking'
import { isRowOnGroup, type PlatformGroup } from '../platformGroups'
import { generateBashScript } from '../scriptGen/bash'
import type { SelectionEntry } from '../selectionEntry'
import type { BundleFile } from '../zipBundle'
import type { Generator, GeneratorContext } from './registry'

export const macosComplianceGenerator: Generator = {
  output: 'compliance',
  intunePlatform: 'macos',
  canGenerateRow(row: RuleRow, platform: PlatformGroup): boolean {
    const languages = platform.outputs.compliance ?? []
    return (
      isRowOnGroup(row, platform) &&
      row.assessment.status === 'automated' &&
      row.checkTypes.some((language) => languages.includes(language))
    )
  },
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult {
    return classifyRule(rule, selection, context.coveredVersions, context.vocabularyIndex, {
      assumeAllVersions: context.allVersionsRuleIds.has(rule.id),
      platform: context.platform,
      output: 'compliance',
    })
  },
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[] {
    return complianceChunkFiles(packChunks(rules, context.vocabularyIndex, {
        scriptFor: (chunkRules) => generateBashScript(chunkRules.map((rule) => rule.plan)),
      }), context.platform)
  },
}
