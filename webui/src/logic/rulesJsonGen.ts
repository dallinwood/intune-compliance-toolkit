import type { Rule } from '../types/library'
import type { GeneratedPlan } from './chunking'
import { displayWithOdvs } from './odv'
import { SYSTEM_USER_SETTINGS_NOTE } from './powershellPlan'
import type { IntuneDataType, IntuneOperator } from './operatorMap'

export interface RemediationString {
  Language: string
  Title: string
  Description: string
}

export interface IntuneRuleEntry {
  SettingName: string
  Operator: IntuneOperator
  DataType: IntuneDataType
  Operand: string | number | boolean
  MoreInfoUrl: string
  RemediationStrings: RemediationString[]
}

const PARAGRAPH_BREAK = /\n\s*\n/

function firstParagraph(text: string): string {
  return text.split(PARAGRAPH_BREAK)[0].trim()
}

// The discovery script reports either the raw value mSCP expects or its own
// in-script comparison as a boolean, so every entry is a plain equality. A
// PowerShell check passes by exit code, which the script reports as true.
export function buildRuleEntry(plan: GeneratedPlan, rule: Rule): IntuneRuleEntry {
  const comparison = plan.kind === 'shell' ? { DataType: plan.dataType, Operand: plan.operand } : { DataType: 'Boolean' as const, Operand: true }
  return {
    SettingName: plan.settingName,
    Operator: 'IsEquals',
    ...comparison,
    MoreInfoUrl: rule.source.upstream_url,
    RemediationStrings: [
      {
        Language: 'en_US',
        Title: displayWithOdvs(rule.title, plan.odvValues),
        Description: [plan.kind === 'powershell' && plan.touchesUserSettings ? SYSTEM_USER_SETTINGS_NOTE : null, displayWithOdvs(firstParagraph(rule.discussion), plan.odvValues)]
          .filter((part) => part !== null && part !== '')
          .join(' '),
      },
    ],
  }
}
