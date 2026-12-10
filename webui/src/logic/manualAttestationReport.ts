import type { ManifestSource, ManualReason, Rule } from '../types/library'
import type { ManualAttestationEntry } from './chunking'
import { displayWithOdvs } from './odv'
import { groupOfApplicability, groupTargets, type PlatformGroup } from './platformGroups'
import { upstreamRuleId } from './ruleDisplay'
import { licenceLeadIn } from './licenceWording'
import type { OdvValues } from './selectionEntry'
import { termDescription, type VocabularyIndex } from './vocabulary'

// The schema allows a manual rule without a reason even though no current
// mSCP rule has one; it is then treated like an explicit "manual".
export function manualReasonText(manualReason: ManualReason | null, index: VocabularyIndex): string {
  const reason = manualReason ?? 'manual'
  return termDescription(index, 'manual_reasons', reason) ?? `mSCP manual reason: ${reason}.`
}

const PARAGRAPH_SEPARATOR = '\n\n'

export function additionalInfoFor(
  rule: Rule,
  odvValues: OdvValues,
  group: PlatformGroup | null = groupOfApplicability(rule.applicability),
): string | null {
  const targets = group === null ? [] : groupTargets(group)
  const additionalInfos = targets
    .flatMap((target) => rule.check?.[target] ?? [])
    .map((item) => item.default?.additional_info?.trim())
    .filter((text): text is string => !!text)
  return additionalInfos.length > 0 ? displayWithOdvs(additionalInfos.join(PARAGRAPH_SEPARATOR), odvValues) : null
}

function attributionLine(source: ManifestSource): string {
  return (
    `Rule content from the ${source.display_name} (${source.repository_url}), ` +
    `${licenceLeadIn(source.license.name)} ${source.license.name} (${source.license.url}). Content modified by this project.`
  )
}

// One line per source that has an entry in the report, ordered by source name
// so the report does not depend on selection order.
function attributionLines(entries: ManualAttestationEntry[], sources: ManifestSource[]): string[] {
  return sources
    .filter((source) => entries.some((entry) => entry.id.startsWith(`${source.name}.`)))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(attributionLine)
}

function indentContinuation(text: string): string {
  return text
    .split('\n')
    .map((line) => (line.trim() === '' ? '' : `  ${line}`))
    .join('\n')
}

function entryLines(entry: ManualAttestationEntry): string[] {
  const lines = [`- **${upstreamRuleId(entry.id)}** - ${entry.title}`, '', indentContinuation(entry.reason), '']
  if (entry.additionalInfo) lines.push(indentContinuation(entry.additionalInfo), '')
  if (entry.automatedSupportRuleIds.length > 0) {
    lines.push(`  Automated support: ${entry.automatedSupportRuleIds.map(upstreamRuleId).join(', ')}`, '')
  }
  return lines
}

// A control with automated support is still attested by hand: the supporting
// checks are evidence, not a substitute. Without any, the report has no groups.
export function buildManualAttestationMarkdown(entries: ManualAttestationEntry[], sources: ManifestSource[]): string {
  const lines = ['# Manual attestation', '']
  if (entries.length === 0) {
    lines.push('No selected rules need manual attestation.', '')
  } else {
    lines.push('These controls cannot be fully checked by a script, but the automated rules in this bundle cover part of each. Verify each one manually.', '')
    const supported = entries.filter((entry) => entry.automatedSupportRuleIds.length > 0)
    if (supported.length === 0) {
      lines.push(...entries.flatMap(entryLines))
    } else {
      const unsupported = entries.filter((entry) => entry.automatedSupportRuleIds.length === 0)
      if (unsupported.length > 0) lines.push(`## No automated support (${unsupported.length})`, '', ...unsupported.flatMap(entryLines))
      lines.push(`## Supported by automated checks in this bundle (${supported.length})`, '', ...supported.flatMap(entryLines))
    }
  }
  const attributions = attributionLines(entries, sources)
  if (attributions.length > 0) lines.push('---', '', ...attributions)
  return lines.join('\n') + '\n'
}
