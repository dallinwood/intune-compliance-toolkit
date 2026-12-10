import type { Chunk, ManualAttestationEntry } from './chunking'
import { buildManualAttestationMarkdown } from './manualAttestationReport'
import type { ManifestSource } from '../types/library'
import type { PlatformGroup } from './platformGroups'
import type { IntuneRuleEntry } from './rulesJsonGen'
import { generateBashScript } from './scriptGen/bash'
import { SUPPORTING_CHECKS_FILE } from './supportingChecksReport'
import type { BundleFile } from './zipBundle'

export const MANUAL_ATTESTATION_FILE = 'manual-attestation.md'

// The exact bytes written to each -rules.json. Packing measures Intune's
// rules-JSON size limit on this, since the limit applies to the uploaded file.
export function serializeRulesJson(entries: IntuneRuleEntry[]): string {
  return JSON.stringify({ Rules: entries }, null, 2) + '\n'
}

function fileSafe(text: string, replacement: string): string {
  return text.replace(/[^A-Za-z0-9._-]/g, replacement)
}

export function bundleBaseName(chunk: Chunk, platform: PlatformGroup): string {
  const base = `${fileSafe(platform.label, '-')}-${chunk.sourceName}-${chunk.releaseTag}-${chunk.section}`
  if (chunk.partNumber === null) return base
  return `${base}-part${chunk.partNumber}-${fileSafe(chunk.firstRuleId, '_')}-to-${fileSafe(chunk.lastRuleId, '_')}`
}

export function partDescription(chunk: Chunk): string | null {
  if (chunk.partNumber === null) return null
  return `Section ${chunk.section}, part ${chunk.partNumber} of ${chunk.partCount}: rules ${chunk.firstRuleId} to ${chunk.lastRuleId}`
}

export function complianceChunkFiles(chunks: Chunk[], platform: PlatformGroup): BundleFile[] {
  return chunks.flatMap((chunk) => {
    const baseName = bundleBaseName(chunk, platform)
    return [
      { path: `${baseName}-discovery.sh`, content: generateBashScript(chunk.rules.map((rule) => rule.plan)) },
      { path: `${baseName}-rules.json`, content: serializeRulesJson(chunk.ruleEntries) },
    ]
  })
}

// The reports shared by every output: the manual-attestation report when any
// control is automatable, and the supporting-checks report when any supporting
// check is included.
export function sharedReportFiles(
  manualEntries: ManualAttestationEntry[],
  sources: ManifestSource[],
  supportingChecksMarkdown: string | null,
): BundleFile[] {
  return [
    ...(manualEntries.length === 0
      ? []
      : [{ path: MANUAL_ATTESTATION_FILE, content: buildManualAttestationMarkdown(manualEntries, sources) }]),
    ...(supportingChecksMarkdown === null ? [] : [{ path: SUPPORTING_CHECKS_FILE, content: supportingChecksMarkdown }]),
  ]
}

// Every file the downloadable zip needs: the chunk files followed by the shared reports.
export function buildBundleFiles(
  platform: PlatformGroup,
  chunks: Chunk[],
  manualEntries: ManualAttestationEntry[],
  sources: ManifestSource[],
  supportingChecksMarkdown: string | null,
): BundleFile[] {
  const files = [
    ...complianceChunkFiles(chunks, platform),
    ...sharedReportFiles(manualEntries, sources, supportingChecksMarkdown),
  ]

  // Unreachable while packChunks groups by source, release and section;
  // kept so a broken invariant fails loudly instead of overwriting a file.
  const seenPaths = new Set<string>()
  for (const file of files) {
    if (seenPaths.has(file.path)) throw new Error(`Two generated bundle files would have the same name: "${file.path}".`)
    seenPaths.add(file.path)
  }
  return files
}
