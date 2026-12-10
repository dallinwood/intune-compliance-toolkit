// How generatable Windows rules are grouped into Intune Remediations packages.
// Design: docs/superpowers/specs/2026-12-10-windows-generators-design.md, goal 8 and Decisions.

import { bundleBaseName, fileSafe, policyDescription } from '../bundleFiles'
import { packChunks, plansOfKind, type GeneratableRule } from '../chunking'
import type { PlatformGroup } from '../platformGroups'
import type { PowerShellRulePlan } from '../powershellPlan'
import { generateDetectionScript, generateRemediationScript } from '../scriptGen/windowsRemediation'
import type { VocabularyIndex } from '../vocabulary'

export type RemediationPackaging = 'section' | 'rule'

export const REMEDIATION_PACKAGE_LIMIT = 200

export interface RemediationPackage {
  baseName: string
  description: string
  plans: PowerShellRulePlan[]
}

// Packing caps the larger of the two scripts, because either one is uploaded to Intune.
function largerScript(rules: GeneratableRule[]): string {
  const plans = plansOfKind(rules, 'powershell')
  const detectionScript = generateDetectionScript(plans)
  const remediationScript = generateRemediationScript(plans)
  return remediationScript.length > detectionScript.length ? remediationScript : detectionScript
}

function packagePerRule(rules: GeneratableRule[], platform: PlatformGroup): RemediationPackage[] {
  return rules.map((rule) => ({
    baseName: `${fileSafe(platform.label, '-')}-${rule.sourceName}-${rule.releaseTag}-${fileSafe(rule.upstreamId, '_')}`,
    description: `Rule ${rule.upstreamId}: ${rule.title}. From ${rule.sourceName} ${rule.releaseTag}.`,
    plans: plansOfKind([rule], 'powershell'),
  }))
}

function packagePerSection(rules: GeneratableRule[], index: VocabularyIndex, platform: PlatformGroup): RemediationPackage[] {
  return packChunks(rules, index, { scriptFor: largerScript }).map((chunk) => ({
    baseName: bundleBaseName(chunk, platform),
    description: policyDescription(chunk),
    plans: plansOfKind(chunk.rules, 'powershell'),
  }))
}

export function remediationPackages(
  rules: GeneratableRule[],
  packaging: RemediationPackaging,
  index: VocabularyIndex,
  platform: PlatformGroup,
): RemediationPackage[] {
  return packaging === 'rule' ? packagePerRule(rules, platform) : packagePerSection(rules, index, platform)
}

export function countRemediationPackages(
  rules: GeneratableRule[],
  packaging: RemediationPackaging,
  index: VocabularyIndex,
  platform: PlatformGroup,
): number {
  return remediationPackages(rules, packaging, index, platform).length
}
