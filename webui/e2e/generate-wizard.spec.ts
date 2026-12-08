import { expect, test } from '@playwright/test'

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
