import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { continueToReview, downloadButton, reviewRule, reviewTotal, settledReviewTotal } from './generateFlow'
import { ALL_RULES_PATH } from './locations'

const EMPTY_MAPPING_INDEX = { schema_version: 1, by_rule: {} }
const EMPTY_CATALOG_INDEX = { schema_version: 1, vendors: [], products: [], licences: [], by_product: {} }

test.describe('step 1', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/baselines/_mappings/_index.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_MAPPING_INDEX) }),
    )
    await page.route('**/catalog/_index.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_CATALOG_INDEX) }),
    )
  })

  test('step 1 offers compliance and greys out the rest', async ({ page }) => {
    await page.goto('/generate')

    const complianceCard = page.getByRole('button', { name: /Compliance policies/ })
    await expect(complianceCard).not.toHaveAttribute('aria-disabled', 'true')
    for (const unsupportedTitle of ['Configuration profiles', 'Remediation scripts']) {
      const card = page.getByRole('button', { name: new RegExp(unsupportedTitle) })
      await expect(card).toHaveAttribute('aria-disabled', 'true')
      await expect(card.getByText('Unsupported').first()).toBeVisible()
    }

    const continueButton = page.getByRole('button', { name: 'Continue' })
    await expect(continueButton).toBeDisabled()
    await complianceCard.click()
    await expect(complianceCard).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('1 selected')).toBeVisible()
    await expect(continueButton).toBeEnabled()
  })
})

async function openCoverStep(page: Page) {
  await page.goto('/generate')
  await page.getByRole('button', { name: /Compliance policies/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'What should it cover?' })).toBeVisible()
}

async function chooseEssentialEightMl1OnMacos(page: Page) {
  await openCoverStep(page)
  await page.getByRole('button', { name: 'macOS', exact: true }).click()
  await page.getByRole('button', { name: /Essential Eight ML1/ }).click()
}

const summaryTotal = (page: Page) => page.getByTestId('scope-total')

test.describe('step 2', () => {
  test('E8 ML1 on macOS loads rules', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)

    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    const directLine = page.getByTestId('scope-summary').getByText(/^Directly from/)
    await expect(directLine).toBeVisible()
    expect(Number(await directLine.locator('xpath=following-sibling::span').innerText())).toBeGreaterThan(0)

    const windowsCard = page.getByRole('button', { name: /Windows 11/ })
    await expect(windowsCard).toHaveAttribute('aria-disabled', 'true')
    await expect(windowsCard.getByText('Unsupported')).toBeVisible()
  })

  test('related adds rules', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    const totalBefore = Number(await summaryTotal(page).innerText())

    await page.getByRole('radio', { name: /Also follow related rules/ }).click()

    await expect(page.getByText('Of which found through related rules')).toBeVisible()
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThanOrEqual(totalBefore)
    }).toPass()
  })

  // E4EIT reaches macOS rules only through related links, so its card drops to 0 when they are turned off.
  test('a chosen framework card that drops to 0 rules can still be unticked', async ({ page }) => {
    await openCoverStep(page)
    await page.getByRole('button', { name: 'macOS', exact: true }).click()
    await page.getByRole('radio', { name: /Also follow related rules/ }).click()
    const userDevicesCard = page.getByRole('button', { name: /E4EIT User devices/ })
    await expect(userDevicesCard).toContainText(/about \d+ rules/, { timeout: 30_000 })
    await userDevicesCard.click()
    await expect(userDevicesCard).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('radio', { name: /Supported rules only/ }).click()
    await expect(userDevicesCard).toContainText('No macOS rules mapped yet')
    await expect(userDevicesCard).not.toHaveAttribute('aria-disabled', 'true')
    await userDevicesCard.click()
    await expect(userDevicesCard).toHaveAttribute('aria-pressed', 'false')
    await expect(userDevicesCard).toHaveAttribute('aria-disabled', 'true')
  })

  test('selected mode is disabled with nothing selected', async ({ page }) => {
    await openCoverStep(page)

    await expect(page.getByRole('button', { name: /My selected rules/ })).toBeDisabled()
    await expect(page.getByText('Select rules in the Frameworks tab first')).toBeVisible()
  })
})

async function waitForRulesToLoad(page: Page) {
  await expect(async () => {
    expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
  }).toPass({ timeout: 30_000 })
}

// Every mSCP value in the committed library has a default, so no real run has a rule that
// needs a value; the needed path is covered by the valueStep unit tests.
test.describe('step 3', () => {
  test('values step appears only when needed', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)
    await waitForRulesToLoad(page)
    const progress = page.getByRole('navigation', { name: 'Generate progress' })
    await expect(progress.getByText('Review & download')).toContainText('3')
    await expect(progress.getByText('Set values')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Review \d+ rules$/ })).toBeVisible()

    await page.getByRole('button', { name: /Essential Eight ML1/ }).click()
    await page.getByRole('button', { name: /CIS Level 1/ }).first().click()
    await waitForRulesToLoad(page)
    await expect(progress.getByText('Set values')).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
  })

  test('a default value can be replaced and shows as set', async ({ page }) => {
    await openCoverStep(page)
    await page.getByRole('button', { name: 'macOS', exact: true }).click()
    await page.getByRole('button', { name: /CIS Level 1/ }).first().click()
    await waitForRulesToLoad(page)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()

    const allRulesChoice = page.getByRole('radio', { name: /All rules with values/ })
    await expect(allRulesChoice).toBeChecked({ timeout: 30_000 })
    const setByYouCount = page.getByTestId('values-count-set')
    await expect(setByYouCount).toHaveText('0')

    const firstCard = page.getByTestId('value-rule-card').first()
    await firstCard.getByRole('button', { name: 'Change' }).click()
    await firstCard.locator('button[aria-pressed="false"]').first().click()

    await expect(setByYouCount).toHaveText('1')
    await expect(firstCard.getByText('Set by you')).toBeVisible()
  })

  test('filling with a framework sets every listed value that framework has', async ({ page }) => {
    await openCoverStep(page)
    await page.getByRole('button', { name: 'macOS', exact: true }).click()
    await page.getByRole('button', { name: /CIS Level 1/ }).first().click()
    await waitForRulesToLoad(page)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('radio', { name: /All rules with values/ }).click()

    await page.getByRole('button', { name: /^Fill all with: .*CIS Level 1.* values$/ }).click()

    await expect(page.getByTestId('values-count-set')).not.toHaveText('0')
  })
})

async function reviewEssentialEightMl1OnMacos(page: Page) {
  await chooseEssentialEightMl1OnMacos(page)
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

// Today's mappings reach NIST SP 800-171 from 800-53 only through related links, so that
// combination is the one that has a linked framework to switch off.
async function reviewNist80053ModerateWithRelatedOnMacos(page: Page) {
  await openCoverStep(page)
  await page.getByRole('button', { name: 'macOS', exact: true }).click()
  await page.getByRole('button', { name: /800-53 Moderate/ }).click()
  await page.getByRole('radio', { name: /Also follow related rules/ }).click()
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

test.describe('step 4', () => {
  test('E8 ML1 macOS run downloads a zip', async ({ page }) => {
    await reviewEssentialEightMl1OnMacos(page)
    expect(await settledReviewTotal(page)).toBeGreaterThan(0)
    await expect(downloadButton(page)).toBeEnabled()

    const downloadEvent = page.waitForEvent('download')
    await downloadButton(page).click()
    const download = await downloadEvent
    expect(download.suggestedFilename()).toMatch(/^intune-toolkit-bundle-\d{4}-\d{2}-\d{2}\.zip$/)
    const fileNames = Object.keys(unzipSync(new Uint8Array(await readFile(await download.path()))))
    expect(fileNames).toContain('manual-attestation.md')
    expect(fileNames.some((fileName) => fileName.endsWith('-discovery.sh'))).toBe(true)
  })

  test('switching a linked framework off lowers the total', async ({ page }) => {
    await reviewNist80053ModerateWithRelatedOnMacos(page)
    const totalBefore = await settledReviewTotal(page)

    const linkedSwitch = page.getByRole('switch', { name: /^Include NIST SP 800-171/ })
    await expect(linkedSwitch).toBeChecked()
    await linkedSwitch.click()

    await expect(linkedSwitch).not.toBeChecked()
    await expect(async () => {
      expect(Number(await reviewTotal(page).innerText())).toBeLessThan(totalBefore)
    }).toPass()
  })

  test('unticking a rule strikes it through and lowers the total', async ({ page }) => {
    await reviewEssentialEightMl1OnMacos(page)
    const totalBefore = await settledReviewTotal(page)

    const firstRule = page.getByTestId('review-rule').first()
    const ruleId = (await firstRule.getAttribute('data-rule-id')) ?? ''
    await firstRule.getByRole('checkbox').click()

    const row = reviewRule(page, ruleId)
    await expect(row.getByRole('checkbox')).not.toBeChecked()
    await expect(row).toContainText('removed by you')
    await expect(row.getByTestId('review-rule-title')).toHaveClass(/line-through/)
    await expect(reviewTotal(page)).toHaveText(String(totalBefore - 1))
  })

  test('toolbar Generate opens the wizard in selected mode', async ({ page }) => {
    await page.addInitScript(() => {
      const selections = Object.fromEntries(
        ['os_gatekeeper_enable', 'os_airdrop_disable'].map((upstreamId) => {
          const ref = { id: `mscp.${upstreamId}`, path: `mscp/rules/${upstreamId}.json` }
          return [ref.id, { ref, enabled: true, odvValues: {} }]
        }),
      )
      window.localStorage.setItem('intune-toolkit:selections', JSON.stringify({ state: { selections }, version: 3 }))
      window.localStorage.setItem('intune-toolkit:generate-wizard', JSON.stringify({ state: { outputs: ['compliance'] }, version: 1 }))
    })
    await page.goto(ALL_RULES_PATH)
    await expect(page.getByText('2 selected')).toBeVisible({ timeout: 15_000 })

    await page.getByRole('button', { name: 'Generate' }).click()

    await expect(page).toHaveURL(/\/generate/)
    await expect(page.getByRole('heading', { name: 'What should it cover?' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'My selected rules · 2' })).toHaveAttribute('aria-pressed', 'true')
  })
})
