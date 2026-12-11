import { expect, type Page } from '@playwright/test'

export const downloadButton = (page: Page) => page.getByRole('button', { name: 'Download (.zip)' })
export const reviewHeading = (page: Page) => page.getByRole('heading', { name: 'Review & download' })
export const reviewTotal = (page: Page) => page.getByTestId('review-total')
export const reviewRule = (page: Page, ruleId: string) => page.locator(`[data-testid="review-rule"][data-rule-id="${ruleId}"]`)

// From step 2 to the review, through the values step when the run has one.
export async function continueToReview(page: Page) {
  const footerButton = page.getByRole('button', { name: /^(Review .+|Continue)$/ })
  await expect(footerButton).toBeEnabled({ timeout: 30_000 })
  const label = await footerButton.innerText()
  await footerButton.click()
  if (label === 'Continue') await page.getByRole('button', { name: 'Continue to review' }).click()
  await expect(reviewHeading(page)).toBeVisible()
}

// From the Generate tab to step 2 with the selected rules chosen for macOS compliance policies.
export async function chooseSelectionForMacos(page: Page) {
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Generate' }).click()
  await expect(page).toHaveURL(/\/generate/)
  await page.getByRole('group', { name: 'Platform' }).getByRole('button', { name: 'macOS', exact: true }).click()
  await page.getByRole('button', { name: /Compliance policies/ }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /^My selected rules/ }).click()
  await expect(page.getByRole('button', { name: /^My selected rules/ })).toHaveAttribute('aria-pressed', 'true')
}

// From the Generate tab to the review of the selected rules as macOS compliance policies.
export async function reviewSelectionForMacos(page: Page) {
  await chooseSelectionForMacos(page)
  await continueToReview(page)
}

// A selection of manual controls alone brings no generatable rule, so step 2 offers no way forward.
export async function expectStepTwoCannotContinue(page: Page) {
  await expect(page.getByTestId('scope-total')).toHaveText('0')
  await expect(page.getByRole('button', { name: /^(Review .+|Continue)$/ })).toBeDisabled()
}

// Waits for the review to finish loading its rules, then returns the number of rules it will generate.
export async function settledReviewTotal(page: Page): Promise<number> {
  await expect(page.getByTestId('review-loading')).toHaveCount(0, { timeout: 60_000 })
  return Number(await reviewTotal(page).innerText())
}
