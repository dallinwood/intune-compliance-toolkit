import { describe, expect, it } from 'vitest'
import type { MappingHop } from './indirectMappings'
import type { MappedRule } from './mappingIndex'
import { buildSupportingChecksMarkdown, type SupportingCheckReportEntry } from './supportingChecksReport'

function link(mapping: string): MappedRule {
  return { rule: 'x', relation: 'supports', direction: 'outgoing', mapping, note: null, release: 'r1', selfRelease: 'r1' }
}

function hop(fromRuleId: string, toRuleId: string, mapping: string): MappingHop {
  return { fromRuleId, toRuleId, step: 'supports', link: link(mapping) }
}

const label = (ruleId: string) => ruleId.slice(ruleId.indexOf('.') + 1)

const directEntry: SupportingCheckReportEntry = {
  ruleId: 'mscp.os_gatekeeper_enable',
  title: 'Enable Gatekeeper',
  depth: 1,
  supports: [
    { controlId: 'asd_ism.ism-0843', path: [hop('mscp.os_gatekeeper_enable', 'asd_ism.ism-0843', 'mscp-to-ism')] },
    { controlId: 'asd_ism.ism-1234', path: [hop('mscp.os_gatekeeper_enable', 'asd_ism.ism-1234', 'mscp-to-ism')] },
  ],
}

const throughEntry: SupportingCheckReportEntry = {
  ruleId: 'mscp.os_example',
  title: 'Example',
  depth: 2,
  supports: [
    {
      controlId: 'asd_ism.ism-1234',
      path: [hop('mscp.os_example', 'asd_ism.ism-0843', 'mscp-to-ism'), hop('asd_ism.ism-0843', 'asd_ism.ism-1234', 'ism-to-ism')],
    },
  ],
}

describe('buildSupportingChecksMarkdown', () => {
  it('lists Direct, Through other rules and Excluded by you with each hop mapping id', () => {
    const markdown = buildSupportingChecksMarkdown(
      [directEntry, throughEntry],
      [{ ...directEntry, ruleId: 'mscp.pwpolicy_x', title: 'Policy' }],
      label,
    )
    expect(markdown).toContain('# Supporting checks')
    expect(markdown).toContain(
      '## Direct\n\n- **os_gatekeeper_enable** - Enable Gatekeeper\n  - Supports ism-0843 (mapping mscp-to-ism)\n  - Supports ism-1234 (mapping mscp-to-ism)',
    )
    expect(markdown).toContain(
      '## Through other rules\n\n- **os_example** - Example\n  - os_example -> supports ism-0843 -> supports ism-1234 (mappings mscp-to-ism, ism-to-ism)',
    )
    expect(markdown).toContain('## Excluded by you\n\n- **pwpolicy_x** - Policy')
    expect(markdown.endsWith('\n')).toBe(true)
    expect(markdown.endsWith('\n\n')).toBe(false)
  })

  it('names a related hop as related, not as support', () => {
    const relatedHop: MappingHop = { ...hop('mscp.os_example', 'asd_ism.ism-0843', 'mscp-to-ism'), step: 'related' }
    const supportsHop = hop('asd_ism.ism-0843', 'asd_ism.ism-1234', 'ism-to-ism')
    const markdown = buildSupportingChecksMarkdown(
      [
        { ...directEntry, supports: [{ controlId: 'asd_ism.ism-0843', path: [relatedHop] }] },
        { ...throughEntry, supports: [{ controlId: 'asd_ism.ism-1234', path: [relatedHop, supportsHop] }] },
      ],
      [],
      label,
    )
    expect(markdown).toContain('  - Is related to ism-0843 (mapping mscp-to-ism)')
    expect(markdown).toContain('  - os_example -> is related to ism-0843 -> supports ism-1234 (mappings mscp-to-ism, ism-to-ism)')
  })

  it('leaves out empty sections', () => {
    const markdown = buildSupportingChecksMarkdown([directEntry], [], label)
    expect(markdown).not.toContain('## Through other rules')
    expect(markdown).not.toContain('## Excluded by you')
  })
})
