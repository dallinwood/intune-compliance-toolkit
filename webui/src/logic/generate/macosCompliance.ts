import type { Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { complianceChunkFiles } from '../bundleFiles'
import { GENERATED_LANGUAGES } from '../checkPlan'
import { classifyRule, packChunks, type ClassificationResult, type GeneratableRule } from '../chunking'
import type { SelectionEntry } from '../selectionEntry'
import type { BundleFile } from '../zipBundle'
import { platformById, isRowOnPlatform } from './platforms'
import type { Generator, GeneratorContext } from './registry'

const MACOS_PLATFORM = platformById('macos')

export const macosComplianceGenerator: Generator = {
  output: 'compliance',
  platform: 'macos',
  canGenerateRow(row: RuleRow): boolean {
    return (
      isRowOnPlatform(row, MACOS_PLATFORM) &&
      row.assessment.status === 'automated' &&
      row.checkTypes.some((language) => GENERATED_LANGUAGES.has(language))
    )
  },
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult {
    return classifyRule(rule, selection, context.coveredVersions, context.vocabularyIndex, {
      assumeAllVersions: context.allVersionsRuleIds.has(rule.id),
    })
  },
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[] {
    return complianceChunkFiles(packChunks(rules, context.vocabularyIndex))
  },
}
