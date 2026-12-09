import { describe, expect, it } from 'vitest'
import { bundleContentHash, bundleFileName } from './bundleHash'

const FILES = [
  { path: 'b/rules.json', content: '{"rules":[1,2]}' },
  { path: 'a/readme.txt', content: 'hello' },
]

describe('bundleContentHash', () => {
  it('gives 8 lowercase hex characters', async () => {
    expect(await bundleContentHash(FILES)).toMatch(/^[0-9a-f]{8}$/)
  })

  it('ignores the order the files are listed in', async () => {
    expect(await bundleContentHash([...FILES].reverse())).toBe(await bundleContentHash(FILES))
  })

  it('changes when one byte of one file changes', async () => {
    const changed = [FILES[0], { ...FILES[1], content: 'hellp' }]
    expect(await bundleContentHash(changed)).not.toBe(await bundleContentHash(FILES))
  })

  it('changes when a file is renamed', async () => {
    const renamed = [FILES[0], { ...FILES[1], path: 'a/readme.md' }]
    expect(await bundleContentHash(renamed)).not.toBe(await bundleContentHash(FILES))
  })

  it('tells apart content that moves between neighbouring files', async () => {
    const first = [{ path: 'a', content: 'xy' }, { path: 'b', content: 'z' }]
    const second = [{ path: 'a', content: 'x' }, { path: 'b', content: 'yz' }]
    expect(await bundleContentHash(first)).not.toBe(await bundleContentHash(second))
  })
})

describe('bundleFileName', () => {
  it('puts the date and hash in the name', () => {
    const name = bundleFileName(new Date('2026-12-09T10:00:00Z'), 'abcdef01')
    expect(name).toBe('intune-toolkit-bundle-2026-12-09-abcdef01.zip')
    expect(name).toMatch(/^intune-toolkit-bundle-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.zip$/)
  })
})
