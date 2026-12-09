import type { BundleFile } from './zipBundle'

const HASH_LENGTH = 8
const NUL_BYTE = 0
const textEncoder = new TextEncoder()

function compareByPath(left: BundleFile, right: BundleFile): number {
  if (left.path === right.path) return 0
  return left.path < right.path ? -1 : 1
}

function serialisedBundle(files: readonly BundleFile[]): Uint8Array {
  const parts: Uint8Array[] = []
  for (const file of [...files].sort(compareByPath)) {
    const contentBytes = textEncoder.encode(file.content)
    parts.push(textEncoder.encode(file.path), Uint8Array.of(NUL_BYTE), textEncoder.encode(String(contentBytes.length)), Uint8Array.of(NUL_BYTE), contentBytes)
  }
  const serialised = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    serialised.set(part, offset)
    offset += part.length
  }
  return serialised
}

// Hashes the files' contents rather than the zip bytes, because zip entries carry timestamps
// and the same bundle would otherwise get a new name on every click.
export async function bundleContentHash(files: readonly BundleFile[]): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', serialisedBundle(files) as BufferSource)
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, HASH_LENGTH)
}

export function bundleFileName(date: Date, hash: string): string {
  return `intune-toolkit-bundle-${date.toISOString().slice(0, 10)}-${hash}.zip`
}
