import type { GenerateOutput } from '../../logic/generate/platforms'
import type { ReviewRuleView } from './ScopeGroupPanel'

export const OUTPUT_MARKERS: Record<GenerateOutput, { letter: string; label: string }> = {
  compliance: { letter: 'C', label: 'Compliance policy' },
  configuration: { letter: 'P', label: 'Configuration profile' },
  remediation: { letter: 'R', label: 'Remediation script' },
}

// A rule the generator rejects is never in the download, whatever its scope choice says.
export function isInDownload(rule: ReviewRuleView): boolean {
  return rule.scopedRule.included && rule.leftOutReason === null
}
