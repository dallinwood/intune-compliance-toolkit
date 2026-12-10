import { describe, expect, it } from 'vitest'
import type { ManifestSource, RuleIndex } from '../types/library'
import { NO_TARGET_KEY, NO_VERSION_KEY } from '../logic/applicability'
import { applicabilityOfVersions } from '../logic/testRuleFixtures'
import { committedPlatformGroup, committedPlatformGroups } from '../logic/testPlatformFixtures'
import { buildRuleRows, coveredVersionsByGroup, coveredVersionsOf } from './ruleRows'

const SOURCE: ManifestSource = {
  name: 'mscp',
  display_name: 'NIST macOS Security Compliance Project',
  provenance: 'official',
  release_tag: 'release_27.0',
  commit_sha: 'c'.repeat(40),
  retrieved_date: '2026-10-20',
  repository_url: 'https://github.com/usnistgov/macos_security',
  license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', rights_holder: 'NIST', modified: true },
  index_path: 'mscp/_index.json',
  rule_count: 2,
  releases: [],
}

const INDEX: RuleIndex = {
  schema_version: 7,
  source: 'mscp',
  rules: [
    {
      id: 'mscp.os_gatekeeper_enable',
      title: 'Enable Gatekeeper',
      file: 'rules/os_gatekeeper_enable.json',
      section: 'os',
      section_path: ['os'],
      assessment: { status: 'automated', manual_reason: null },
      architecture: null,
      applicability: applicabilityOfVersions({
        'macOS 9.0': [{ name: 'zeta', severity: null }],
        'macOS 26.0': [{ name: 'cis_lvl1', severity: null }, { name: 'disa_stig', severity: 'medium' }],
        'macOS 15.0': [{ name: 'cis_lvl1', severity: null }],
      }),
      tags: ['800-53r5_high'],
      has_odv: false,
    },
    {
      id: 'mscp.pwpolicy_minimum_length_enforce',
      title: 'Require a Minimum Password Length of $ODV_value Characters',
      file: 'rules/pwpolicy_minimum_length_enforce.json',
      section: 'pwpolicy',
      section_path: ['pwpolicy'],
      assessment: { status: 'manual', manual_reason: 'manual' },
      architecture: 'arm64',
      applicability: applicabilityOfVersions({ 'macOS 27.0': [{ name: 'cis_lvl2', severity: null }] }),
      tags: [],
      has_odv: true,
    },
  ],
}

describe('buildRuleRows', () => {
  const rows = buildRuleRows(SOURCE, INDEX)

  it('joins the index directory with the entry file to build the ref path', () => {
    expect(rows[0].ref).toEqual({ id: 'mscp.os_gatekeeper_enable', path: 'mscp/rules/os_gatekeeper_enable.json' })
  })

  it('carries the full section path from the index entry', () => {
    const [nestedRow] = buildRuleRows(SOURCE, {
      ...INDEX,
      rules: [{ ...INDEX.rules[0], section: 'Guideline', section_path: ['Guideline', 'Section', 'Topic'] }],
    })
    expect(nestedRow.sectionPath).toEqual(['Guideline', 'Section', 'Topic'])
    expect(nestedRow.section).toBe('Guideline')
  })

  it('falls back to a one-level path for an index cached from before section_path existed', () => {
    const { section_path: _omitted, ...entryWithoutPath } = INDEX.rules[0]
    const [oldRow] = buildRuleRows(SOURCE, { ...INDEX, rules: [entryWithoutPath as typeof INDEX.rules[0]] })
    expect(oldRow.sectionPath).toEqual(['os'])
  })

  it('uses just the file when the index sits at the baselines root', () => {
    const [rootRow] = buildRuleRows({ ...SOURCE, index_path: '_index.json' }, INDEX)
    expect(rootRow.ref.path).toBe('rules/os_gatekeeper_enable.json')
  })

  it('carries the target keys in entry order', () => {
    expect(rows.map((row) => row.targetKeys)).toEqual([['macOS'], ['macOS']])
  })

  it('carries source name and release tag', () => {
    expect(rows[0].sourceName).toBe('mscp')
    expect(rows[0].releaseTag).toBe('release_27.0')
  })

  it('sorts scopeKeys numerically descending', () => {
    expect(rows[0].scopeKeys).toEqual(['macOS 26.0', 'macOS 15.0', 'macOS 9.0'])
  })

  it('builds benchmarks as the sorted union over all versions', () => {
    expect(rows[0].benchmarks).toEqual(['cis_lvl1', 'disa_stig', 'zeta'])
  })

  it('maps the remaining index fields', () => {
    expect(rows[1]).toMatchObject({
      title: 'Require a Minimum Password Length of $ODV_value Characters',
      section: 'pwpolicy',
      assessment: { status: 'manual', manual_reason: 'manual' },
      architecture: 'arm64',
      hasOdv: true,
      checkTypes: [],
      remediationTypes: [],
    })
  })
})

describe('buildRuleRows for entries without a target or version', () => {
  const unversionedIndex: RuleIndex = {
    ...INDEX,
    rules: [
      {
        ...INDEX.rules[0],
        id: 'ism.ism-1667',
        file: 'rules/ism-1667.json',
        applicability: [
          {
            target: null,
            version: null,
            benchmarks: [
              { name: 'e8_ml3', severity: null },
              { name: 'ism_protected', severity: null },
            ],
          },
        ],
      },
      { ...INDEX.rules[0], id: 'mscp.os_gatekeeper_rearm', applicability: [{ target: 'macOS', version: null, benchmarks: [] }] },
    ],
  }
  const unversionedRows = buildRuleRows(SOURCE, unversionedIndex)

  it('gives the ISM-shaped row the "none" target and scope keys and its benchmarks', () => {
    expect(unversionedRows[0]).toMatchObject({ targetKeys: [NO_TARGET_KEY], scopeKeys: [NO_VERSION_KEY], benchmarks: ['e8_ml3', 'ism_protected'] })
  })

  it('gives the version-less macOS row the "none" scope key and no benchmarks', () => {
    expect(unversionedRows[1]).toMatchObject({ targetKeys: ['macOS'], scopeKeys: [NO_VERSION_KEY], benchmarks: [] })
  })

  it('does not count the "none" scope as a covered macOS version', () => {
    expect(coveredVersionsOf(unversionedRows, committedPlatformGroup('macos'))).toEqual([])
  })
})

describe('coveredVersionsOf', () => {
  it('is the union of the bare versions on one platform group, sorted descending', () => {
    expect(coveredVersionsOf(buildRuleRows(SOURCE, INDEX), committedPlatformGroup('macos'))).toEqual(['27.0', '26.0', '15.0', '9.0'])
  })

  it('ignores versions the group does not list', () => {
    const windowsIndex: RuleIndex = {
      ...INDEX,
      rules: [
        {
          ...INDEX.rules[1],
          applicability: applicabilityOfVersions({ 'macOS 27.0': [], 'Windows 11': [], 'Windows 99.0': [], 'Windows Server-2022': [] }),
        },
      ],
    }
    const windowsRows = buildRuleRows(SOURCE, windowsIndex)
    expect(coveredVersionsOf(windowsRows, committedPlatformGroup('macos'))).toEqual(['27.0'])
    expect(coveredVersionsOf(windowsRows, committedPlatformGroup('windows'))).toEqual(['11'])
  })

  it('is keyed by platform group id', () => {
    expect(coveredVersionsByGroup(buildRuleRows(SOURCE, INDEX), committedPlatformGroups())).toEqual({
      macos: ['27.0', '26.0', '15.0', '9.0'],
      windows: [],
    })
  })
})

describe('buildRuleRows with overlays', () => {
  it('builds rows from the overlaid index entries, with section following section_path', () => {
    const overlays = [
      {
        id: 'custom',
        targets: [{ rule: 'mscp.os_gatekeeper_enable', release: 'release_27.0' }],
        fields: { title: 'Custom title', tags: ['custom-tag'], section_path: { $replace: ['custom-section'] } },
      },
    ]

    const [gatekeeper, other] = buildRuleRows(SOURCE, INDEX, overlays)

    expect(gatekeeper.title).toBe('Custom title')
    expect(gatekeeper.tags).toEqual(['800-53r5_high', 'custom-tag'])
    expect(gatekeeper.section).toBe('custom-section')
    expect(gatekeeper.sectionPath).toEqual(['custom-section'])
    expect(other).toEqual(buildRuleRows(SOURCE, INDEX)[1])
  })

  it('turns hasOdv on when an overlay replaces odvs with a list', () => {
    const odv = { name: 'value', datatype: 'number', description: 'Value', validation: null, recommended: 5, by_benchmark: {}, quoting: 'unquoted' }
    const overlays = [{ id: 'odv', targets: [{ rule: 'mscp.os_gatekeeper_enable', release: 'release_27.0' }], fields: { odvs: { $replace: [odv] } } }]

    expect(buildRuleRows(SOURCE, INDEX, overlays)[0].hasOdv).toBe(true)
  })

  it('turns hasOdv off when an overlay replaces odvs with an empty list', () => {
    const overlays = [{ id: 'odv', targets: [{ rule: 'mscp.pwpolicy_minimum_length_enforce', release: 'release_27.0' }], fields: { odvs: { $replace: [] } } }]

    expect(buildRuleRows(SOURCE, INDEX, overlays)[1].hasOdv).toBe(false)
  })
})
