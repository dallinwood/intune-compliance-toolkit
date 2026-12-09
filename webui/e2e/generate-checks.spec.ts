import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { newestReleaseChange } from '../src/logic/generateChecks'
import type { HistoryIndex } from '../src/logic/historyIndex'
import { downloadButton, reviewRule, reviewSelectionForMacos, settledReviewTotal } from './generateFlow'
import { ALL_RULES_PATH } from './locations'

const EMPTY_MAPPING_INDEX = { schema_version: 1, by_rule: {} }
const EMPTY_CATALOG_INDEX = { schema_version: 1, vendors: [], products: [], licences: [], by_product: {} }

test.beforeEach(async ({ page }) => {
  await page.route('**/baselines/_mappings/_index.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_MAPPING_INDEX) }),
  )
  await page.route('**/catalog/_index.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_CATALOG_INDEX) }),
  )
})

const mscpHistory = JSON.parse(
  readFileSync(new URL('../.generated/baselines/_history/mscp.json', import.meta.url), 'utf8'),
) as HistoryIndex

const manifest = JSON.parse(readFileSync(new URL('../../baselines/_manifest.json', import.meta.url), 'utf8')) as {
  sources: { name: string; release_tag: string }[]
}
const mscpRelease = manifest.sources.find((source) => source.name === 'mscp')?.release_tag ?? ''
const mscpIndex = JSON.parse(
  readFileSync(new URL(`../../baselines/mscp/releases/${mscpRelease}/_index.json`, import.meta.url), 'utf8'),
) as { rules: { id: string; assessment: { status: string }; check_types: string[]; has_odv: boolean }[] }
// Rules the review lists as generatable compliance rules without a values step in front of it.
const plainAutomatedRuleIds = new Set(
  mscpIndex.rules
    .filter((rule) => rule.assessment.status === 'automated' && rule.check_types.includes('bash') && !rule.has_odv)
    .map((rule) => rule.id),
)

const mscpRuleIds = Object.keys(mscpHistory.rules).filter((ruleId) => plainAutomatedRuleIds.has(ruleId))
const CHANGED_RULE_ID = mscpRuleIds.find((ruleId) => newestReleaseChange(mscpHistory, ruleId)?.kind === 'changed') ?? ''
const CLEAN_RULE_ID =
  mscpRuleIds.find(
    (ruleId) => newestReleaseChange(mscpHistory, ruleId) === null && mscpHistory.rules[ruleId].versions.every((version) => version !== null),
  ) ?? ''

async function selectRules(page: Page, selections: { ruleId: string; odvValue: string | null }[]) {
  await page.addInitScript((entries) => {
    const persistedSelections: Record<string, unknown> = {}
    for (const { ruleId, odvValue } of entries) {
      const upstreamId = ruleId.slice(ruleId.indexOf('.') + 1)
      const ref = { id: ruleId, path: `mscp/rules/${upstreamId}.json` }
      persistedSelections[ruleId] = { ref, enabled: true, odvValues: odvValue === null ? {} : { value: odvValue } }
    }
    window.localStorage.setItem('intune-toolkit:selections', JSON.stringify({ state: { selections: persistedSelections }, version: 3 }))
  }, selections)
  await page.goto(ALL_RULES_PATH)
  await expect(page.getByText(`${selections.length} selected`)).toBeVisible({ timeout: 10_000 })
  await reviewSelectionForMacos(page)
}

const checksLine = (page: Page) => page.getByTestId('checks-status')
const noteIcon = (page: Page, ruleId: string) => reviewRule(page, ruleId).getByTestId('rule-note-icon')
const popover = (page: Page) => page.getByTestId('rule-note-popover')

test('a rule with an invalid organisation value shows a warning on its row and does not block the download', async ({ page }) => {
  expect(CLEAN_RULE_ID).not.toBe('')
  await selectRules(page, [
    { ruleId: 'mscp.pwpolicy_minimum_length_enforce', odvValue: "12'" },
    { ruleId: CLEAN_RULE_ID, odvValue: null },
  ])

  expect(await settledReviewTotal(page)).toBe(1)
  await expect(reviewRule(page, 'mscp.pwpolicy_minimum_length_enforce')).toContainText('Needs a value')
  await expect(checksLine(page)).toContainText('No problems that block the download', { timeout: 15_000 })
  await expect(checksLine(page)).toContainText('1 rule needs a value')

  const icon = noteIcon(page, 'mscp.pwpolicy_minimum_length_enforce')
  await expect(icon).toHaveAccessibleName(/Needs attention/)
  await icon.click()
  await expect(popover(page)).toContainText('Left out of the download until each has a valid organisation value')
  await expect(popover(page)).toContainText('Organization value is invalid: Value must be a whole number.')
  await expect(downloadButton(page)).toBeEnabled()

  await popover(page).getByRole('button', { name: 'Set values' }).click()
  await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
})

test('a rule changed between the last two mSCP releases shows a note icon that opens on its row', async ({ page }) => {
  expect(CHANGED_RULE_ID).not.toBe('')
  await selectRules(page, [{ ruleId: CHANGED_RULE_ID, odvValue: null }])

  const icon = noteIcon(page, CHANGED_RULE_ID)
  await expect(icon).toBeVisible({ timeout: 15_000 })
  await expect(icon).toHaveAccessibleName(/^Note:/)
  await expect(popover(page)).toHaveCount(0)
  await icon.click()
  await expect(popover(page)).toContainText('Changed in the newest release')
  await expect(popover(page)).toContainText('since')
  await expect(checksLine(page)).toContainText('1 rule has notes')
})

test('a failing history index shows history-unavailable in the summary and the download still works', async ({ page }) => {
  await page.route('**/baselines/_history/mscp.json', (route) => route.fulfill({ status: 404, body: 'Not found' }))
  await selectRules(page, [{ ruleId: 'mscp.os_gatekeeper_enable', odvValue: null }])

  await expect(checksLine(page)).toContainText('Release history could not be loaded for', { timeout: 15_000 })
  await expect(downloadButton(page)).toBeEnabled()
})

test('a clean selection shows no problems that block the download', async ({ page }) => {
  expect(CLEAN_RULE_ID).not.toBe('')
  await selectRules(page, [{ ruleId: CLEAN_RULE_ID, odvValue: null }])

  await expect(checksLine(page)).toContainText('No problems that block the download', { timeout: 15_000 })
  await expect(page.getByTestId('rule-note-icon')).toHaveCount(0)
  await expect(checksLine(page)).not.toContainText('Running checks')
})
