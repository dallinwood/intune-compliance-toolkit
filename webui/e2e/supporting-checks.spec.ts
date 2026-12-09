import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { buildMappingIndex } from '../src/logic/mappingIndex'
import { downloadButton, reviewHeading, reviewRule, reviewSelectionForMacos, reviewTotal, settledReviewTotal } from './generateFlow'
import { ALL_RULES_PATH } from './locations'

const manifest = JSON.parse(readFileSync(new URL('../../baselines/_manifest.json', import.meta.url), 'utf8')) as {
  sources: { name: string; release_tag: string }[]
}
const currentReleaseOf = (sourceName: string) => manifest.sources.find((source) => source.name === sourceName)?.release_tag ?? ''
const ISM_RELEASE = currentReleaseOf('asd_ism')
const MSCP_RELEASE = currentReleaseOf('mscp')

const MEDIA_CONTROL = 'asd_ism.ism-0459'
const HARDENING_CONTROL = 'asd_ism.ism-1622'
const DIRECT_SUPPORTER = 'mscp.os_gatekeeper_enable'
const VALUE_SUPPORTER = 'mscp.pwpolicy_minimum_length_enforce'
const CHAIN_SUPPORTER = 'mscp.os_sip_enable'
const MANUAL_MIDDLE_RULE = 'mscp.os_error_message'
const SELECTED_AUTOMATED_SUPPORTER = 'mscp.os_airdrop_disable'

const upstreamId = (ruleId: string) => ruleId.slice(ruleId.indexOf('.') + 1)
const endpoint = (id: string, release: string) => ({ kind: 'rule', id, release })
const ISM_MAPPING_ID = 'supporting-fixture'

// Two ISM controls; the gatekeeper check supports the media control, the password length check (it has
// an organization value) supports both, and the SIP check reaches the hardening control through a
// manual rule, so it is offered only as "through other rules".
const mappingFiles = [
  {
    fileName: `${ISM_MAPPING_ID}.json`,
    value: {
      schema_version: 1,
      id: ISM_MAPPING_ID,
      links: [
        { relation: 'supports', from: [endpoint(DIRECT_SUPPORTER, MSCP_RELEASE)], to: [endpoint(MEDIA_CONTROL, ISM_RELEASE)] },
        {
          relation: 'supports',
          from: [endpoint(VALUE_SUPPORTER, MSCP_RELEASE)],
          to: [endpoint(MEDIA_CONTROL, ISM_RELEASE), endpoint(HARDENING_CONTROL, ISM_RELEASE)],
        },
        { relation: 'supports', from: [endpoint(MANUAL_MIDDLE_RULE, MSCP_RELEASE)], to: [endpoint(HARDENING_CONTROL, ISM_RELEASE)] },
        { relation: 'supports', from: [endpoint(CHAIN_SUPPORTER, MSCP_RELEASE)], to: [endpoint(MANUAL_MIDDLE_RULE, MSCP_RELEASE)] },
        { relation: 'supports', from: [endpoint(SELECTED_AUTOMATED_SUPPORTER, MSCP_RELEASE)], to: [endpoint(HARDENING_CONTROL, ISM_RELEASE)] },
      ],
    },
  },
]

interface SeedSelection {
  ruleId: string
  odvValue?: string | number | null
  enabled?: boolean
}

async function seed(page: Page, selections: SeedSelection[], supportingChecks?: { includeSupporting: boolean; overrides: Record<string, string> }) {
  await page.addInitScript(
    ({ selectionsToSeed, supportingToSeed }) => {
      if (window.localStorage.getItem('intune-toolkit:seeded') !== null) return
      window.localStorage.setItem('intune-toolkit:seeded', '1')
      const persisted = Object.fromEntries(
        selectionsToSeed.map(({ ruleId, odvValue, enabled }) => {
          const source = ruleId.slice(0, ruleId.indexOf('.'))
          const ref = { id: ruleId, path: `${source}/rules/${ruleId.slice(ruleId.indexOf('.') + 1)}.json` }
          return [ruleId, { ref, enabled: enabled ?? true, odvValues: odvValue === undefined || odvValue === null ? {} : { value: odvValue } }]
        }),
      )
      window.localStorage.setItem('intune-toolkit:selections', JSON.stringify({ state: { selections: persisted }, version: 3 }))
      if (supportingToSeed) window.localStorage.setItem('intune-toolkit:supporting-checks', JSON.stringify({ state: supportingToSeed, version: 1 }))
    },
    { selectionsToSeed: selections, supportingToSeed: supportingChecks ?? null },
  )
}

test.beforeEach(async ({ page }) => {
  const mappingIndex = buildMappingIndex(mappingFiles, () => {})
  await page.route('**/baselines/_mappings/_index.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mappingIndex) }),
  )
})

async function openReview(page: Page, selectedCount: number) {
  await page.goto(ALL_RULES_PATH)
  await expect(page.getByText(`${selectedCount} selected`)).toBeVisible({ timeout: 15_000 })
  await reviewSelectionForMacos(page)
}

const linkedPanel = (page: Page, label: string) => page.locator('[data-testid="linked-framework"]').filter({ hasText: label })

test('a selection with no supporting rules says there are no linked frameworks', async ({ page }) => {
  await seed(page, [{ ruleId: DIRECT_SUPPORTER }])
  await openReview(page, 1)
  expect(await settledReviewTotal(page)).toBe(1)
  await expect(page.getByText('No linked frameworks for this selection.')).toBeVisible()
})

test('the supporting rules of selected manual controls are listed, through other rules as a linked framework', async ({ page }) => {
  await seed(page, [{ ruleId: MEDIA_CONTROL }, { ruleId: HARDENING_CONTROL }])
  await openReview(page, 2)

  expect(await settledReviewTotal(page)).toBe(4)
  for (const ruleId of [DIRECT_SUPPORTER, VALUE_SUPPORTER, SELECTED_AUTOMATED_SUPPORTER]) {
    await expect(reviewRule(page, ruleId).getByRole('checkbox')).toBeChecked()
  }
  await expect(reviewRule(page, VALUE_SUPPORTER)).toContainText('supports ism-0459, ism-1622')

  const throughOtherRules = linkedPanel(page, 'NIST mSCP')
  await expect(throughOtherRules).toContainText('+1 rule')
  await throughOtherRules.getByRole('button', { name: /Show rules/ }).click()
  await expect(reviewRule(page, CHAIN_SUPPORTER)).toContainText('linked via os_error_message, which supports ism-1622')
  await expect(reviewRule(page, CHAIN_SUPPORTER).getByRole('checkbox')).toBeChecked()

  await expect(page.getByRole('button', { name: 'Coverage summary · 2 controls' })).toBeVisible()
})

test('a removed supporting rule leaves the total and the download lists it as excluded', async ({ page }) => {
  await seed(page, [{ ruleId: MEDIA_CONTROL }, { ruleId: HARDENING_CONTROL }])
  await openReview(page, 2)
  expect(await settledReviewTotal(page)).toBe(4)

  await reviewRule(page, DIRECT_SUPPORTER).getByRole('checkbox').click()
  await expect(reviewRule(page, DIRECT_SUPPORTER)).toContainText('removed by you')
  await expect(reviewTotal(page)).toHaveText('3')

  const downloadEvent = page.waitForEvent('download')
  await downloadButton(page).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadEvent).path())))
  expect(Object.keys(files)).toContain('supporting-checks.md')
  expect(Object.keys(files)).toContain('manual-attestation.md')

  const supporting = new TextDecoder().decode(files['supporting-checks.md'])
  expect(supporting).toContain(`**${upstreamId(VALUE_SUPPORTER)}**`)
  expect(supporting).toContain(`(mapping ${ISM_MAPPING_ID})`)
  expect(supporting).toContain('## Excluded by you')
  expect(supporting.indexOf(`**${upstreamId(DIRECT_SUPPORTER)}**`)).toBeGreaterThan(supporting.indexOf('## Excluded by you'))

  const attestation = new TextDecoder().decode(files['manual-attestation.md'])
  expect(attestation).toContain('## Supported by automated checks in this bundle (2)')
  expect(attestation).toContain(
    `Automated support: ${upstreamId(SELECTED_AUTOMATED_SUPPORTER)}, ${upstreamId(CHAIN_SUPPORTER)}, ${upstreamId(VALUE_SUPPORTER)}`,
  )
})

test('a supporting rule with an organisation value shows it, and Change edits it in a popover with a link to the values step', async ({ page }) => {
  await seed(page, [{ ruleId: MEDIA_CONTROL }])
  await openReview(page, 1)
  await settledReviewTotal(page)

  const row = reviewRule(page, VALUE_SUPPORTER)
  await expect(row).toContainText('Require a Minimum Password Length of 6 Characters')
  await expect(row.getByTestId('value-chip')).toHaveText('6')
  await row.getByRole('button', { name: 'Change' }).click()
  await page.getByTestId('review-value-popover').getByRole('button', { name: 'Open in Set values' }).click()
  await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
  await page.getByRole('button', { name: 'Continue to review' }).click()
  await expect(reviewHeading(page)).toBeVisible()
})

test('an invalid stored value on a supporting rule flags it without blocking the download', async ({ page }) => {
  await seed(page, [{ ruleId: MEDIA_CONTROL }, { ruleId: VALUE_SUPPORTER, enabled: false, odvValue: "12'" }])
  await openReview(page, 1)

  expect(await settledReviewTotal(page)).toBe(1)
  await expect(reviewRule(page, VALUE_SUPPORTER)).toContainText('Needs a value')
  await expect(downloadButton(page)).toBeEnabled()
  await expect(page.getByRole('navigation', { name: 'Generate progress' }).getByText('1 needed')).toBeVisible()

  // The values step makes the same call as the review: an invalid stored value needs fixing, even with a default.
  await reviewRule(page, VALUE_SUPPORTER).getByRole('button', { name: 'Set a value' }).click()
  await page.getByTestId('review-value-popover').getByRole('button', { name: 'Open in Set values' }).click()
  await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Only rules that need a value/ })).toBeChecked()
  await expect(valueCard(page, VALUE_SUPPORTER)).toContainText('Needs a value')
  await expect(page.getByTestId('values-count-needed')).toHaveText('1')
})

const valueCard = (page: Page, ruleId: string) => page.locator(`[data-testid="value-rule-card"][data-rule-id="${ruleId}"]`)
const NOTHING_TO_DOWNLOAD = 'Nothing to download: every rule is unticked, still needs a value, or has a warning.'

// Every committed mSCP value has a default, so the rule is served without one to reach the "no suggestion" path.
async function serveValueSupporterWithoutDefault(page: Page) {
  await page.route(`**/mscp/**/rules/${upstreamId(VALUE_SUPPORTER)}.json`, async (route) => {
    const response = await route.fetch()
    const rule = (await response.json()) as { odvs: { recommended: unknown; by_benchmark: Record<string, unknown> }[] }
    for (const odv of rule.odvs) {
      odv.recommended = null
      odv.by_benchmark = {}
    }
    await route.fulfill({ response, json: rule })
  })
}

test('leaving the only value rule out keeps its card on the values step, with undo', async ({ page }) => {
  await serveValueSupporterWithoutDefault(page)
  await seed(page, [{ ruleId: MEDIA_CONTROL }])
  await openReview(page, 1)
  await settledReviewTotal(page)

  await reviewRule(page, VALUE_SUPPORTER).getByRole('button', { name: 'Set a value' }).click()
  await page.getByTestId('review-value-popover').getByRole('button', { name: 'Open in Set values' }).click()
  const card = valueCard(page, VALUE_SUPPORTER)
  await expect(card).toContainText('Needs a value')
  await card.getByRole('button', { name: 'Leave this rule out of the download' }).click()

  await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
  await expect(card).toContainText('Left out')
  await expect(page.getByTestId('values-count-needed')).toHaveText('0')
  await expect(page.getByTestId('values-count-left-out')).toHaveText('1')

  await card.getByRole('button', { name: 'Left out of the download (undo)' }).click()
  await expect(card).toContainText('Needs a value')
  await expect(page.getByTestId('values-count-needed')).toHaveText('1')
})

test('a run with nothing to generate says why the download is disabled', async ({ page }) => {
  await seed(page, [{ ruleId: VALUE_SUPPORTER, odvValue: "12'" }])
  await openReview(page, 1)

  expect(await settledReviewTotal(page)).toBe(0)
  await expect(downloadButton(page)).toBeDisabled()
  await expect(page.getByTestId('nothing-to-download')).toHaveText(NOTHING_TO_DOWNLOAD)

  await page.setViewportSize({ width: 375, height: 800 })
  await expect(page.getByText(NOTHING_TO_DOWNLOAD).last()).toBeVisible()
})

test('supporting check choices survive an export and an import', async ({ page }) => {
  await seed(page, [{ ruleId: MEDIA_CONTROL }], { includeSupporting: true, overrides: { [DIRECT_SUPPORTER]: 'exclude', [CHAIN_SUPPORTER]: 'include' } })
  await page.goto(ALL_RULES_PATH)
  await expect(page.getByText('1 selected')).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const exportedPath = await (await downloadEvent).path()
  const exported = JSON.parse(await readFile(exportedPath, 'utf8')) as { supportingChecks?: unknown }
  expect(exported.supportingChecks).toEqual({ includeSupporting: true, overrides: { [DIRECT_SUPPORTER]: 'exclude', [CHAIN_SUPPORTER]: 'include' } })

  await page.evaluate(() => window.localStorage.removeItem('intune-toolkit:supporting-checks'))
  await page.evaluate(() => window.localStorage.removeItem('intune-toolkit:selections'))
  await page.reload()
  await expect(page.getByText('0 selected')).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.locator('input[type="file"]').setInputFiles(exportedPath)
  await expect(page.getByText('1 selected')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => JSON.parse(window.localStorage.getItem('intune-toolkit:supporting-checks') ?? '{}').state))
    .toEqual({ includeSupporting: true, overrides: { [DIRECT_SUPPORTER]: 'exclude', [CHAIN_SUPPORTER]: 'include' } })
})
