import { expect, test, type Page } from '@playwright/test'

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
