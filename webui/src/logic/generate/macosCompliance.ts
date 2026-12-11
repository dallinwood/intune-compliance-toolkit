import type { Rule } from '../../types/library'
import type { RuleRow } from '../../types/rule-row'
import { complianceChunkFiles } from '../bundleFiles'
import { classifyRule, packChunks, plansOfKind, type Chunk, type ClassificationResult, type GeneratableRule } from '../chunking'
import { canScriptRowFor, type PlatformGroup } from '../platformGroups'
import { generateBashScript } from '../scriptGen/bash'
import type { SelectionEntry } from '../selectionEntry'
import type { BundleFile } from '../zipBundle'
import type { Generator, GeneratorContext } from './registry'

function packedChunks(rules: GeneratableRule[], context: GeneratorContext): Chunk[] {
  return packChunks(rules, context.vocabularyIndex, {
    scriptFor: (chunkRules) => generateBashScript(plansOfKind(chunkRules, 'shell')),
  })
}

export const macosComplianceGenerator: Generator = {
  output: 'compliance',
  intunePlatform: 'macos',
  canGenerateRow(row: RuleRow, platform: PlatformGroup): boolean {
    return canScriptRowFor(row, platform, 'compliance')
  },
  classify(rule: Rule, selection: SelectionEntry, context: GeneratorContext): ClassificationResult {
    return classifyRule(rule, selection, context.coveredVersions, context.vocabularyIndex, {
      assumeAllVersions: context.allVersionsRuleIds.has(rule.id),
      platform: context.platform,
      output: 'compliance',
    })
  },
  buildFiles(rules: GeneratableRule[], context: GeneratorContext): BundleFile[] {
    return complianceChunkFiles(packedChunks(rules, context), context.platform)
  },
  countResources(rules: GeneratableRule[], context: GeneratorContext): number {
    return packedChunks(rules, context).length
  },
}
