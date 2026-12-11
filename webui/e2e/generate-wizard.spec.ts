import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import { unzipSync } from 'fflate'
import { continueToReview, downloadButton, reviewHeading, reviewRule, reviewTotal, settledReviewTotal } from './generateFlow'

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
    const configurationCard = page.getByRole('button', { name: /Configuration profiles/ })
    await expect(configurationCard).toHaveAttribute('aria-disabled', 'true')
    await expect(configurationCard.getByText('Unsupported').first()).toBeVisible()

    const continueButton = page.getByRole('button', { name: 'Continue' })
    await expect(continueButton).toBeDisabled()
    await complianceCard.click()
    await expect(complianceCard).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('1 selected')).toBeVisible()
    await expect(continueButton).toBeDisabled()
    await platformCard(page, 'macOS').click()
    await expect(continueButton).toBeEnabled()
  })

  test('ticking an output before any platform shows no broken unsupported-output warning', async ({ page }) => {
    await page.goto('/generate')
    await page.getByRole('button', { name: /Compliance policies/ }).click()
    await expect(page.getByText('1 selected')).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: "can't be built for" })).toHaveCount(0)
  })

  test('a stored platform the platforms file no longer lists does not crash step 1', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'intune-toolkit:generate-wizard',
        JSON.stringify({ state: { step: 'outputs', outputs: ['compliance'], platforms: ['retired-platform'] }, version: 4 }),
      )
    })
    await page.goto('/generate')
    await expect(page.getByRole('heading', { name: 'Which platforms?' })).toBeVisible()
    await expect(platformCard(page, 'macOS')).toHaveAttribute('aria-pressed', 'false')
  })

  test('several platforms can be ticked, and the unsupported-output warning blocks Next', async ({ page }) => {
    await page.goto('/generate')
    const macos = platformCard(page, 'macOS')
    const windows = platformCard(page, 'Windows')
    await expect(macos).toHaveAttribute('aria-pressed', 'false')
    await macos.focus()
    await page.keyboard.press('Enter')
    await windows.click()
    await expect(macos).toHaveAttribute('aria-pressed', 'true')
    await expect(windows).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('button', { name: /Remediation scripts/ }).click()
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
    await expect(continueButton).toBeEnabled()
    await expect(page.getByText("can't be built for")).toHaveCount(0)

    await windows.click()
    await expect(page.getByText("Remediation scripts can't be built for macOS. Choose a platform that supports it, or untick it.")).toBeVisible()
    await expect(continueButton).toBeDisabled()

    await page.getByRole('button', { name: /Remediation scripts/ }).click()
    await page.getByRole('button', { name: /Compliance policies/ }).click()
    await expect(continueButton).toBeEnabled()
  })

  test('step 2 has no platform cards', async ({ page }) => {
    await openCoverStep(page)
    await expect(page.getByRole('heading', { name: 'Platform', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'macOS', exact: true })).toHaveCount(0)
  })

  test('Windows offers compliance and remediation, macOS remediation is unsupported', async ({ page }) => {
    await page.goto('/generate')

    const remediationCard = page.getByRole('button', { name: /Remediation scripts/ })
    await expect(remediationCard).not.toHaveAttribute('aria-disabled', 'true')
    await expect(remediationCard.getByText('Windows', { exact: true })).toBeVisible()
    await expect(remediationCard.getByText('macOS: Unsupported')).toBeVisible()
    const complianceCard = page.getByRole('button', { name: /Compliance policies/ })
    await expect(complianceCard.getByText('Windows', { exact: true })).toBeVisible()
    await expect(complianceCard.getByText('macOS', { exact: true })).toBeVisible()
  })

  test('configuration profiles are unsupported everywhere', async ({ page }) => {
    await page.goto('/generate')

    const configurationCard = page.getByRole('button', { name: /Configuration profiles/ })
    await expect(configurationCard).toHaveAttribute('aria-disabled', 'true')
    await expect(configurationCard.getByText('Windows: Unsupported')).toBeVisible()
    await expect(configurationCard.getByText('macOS: Unsupported')).toBeVisible()
  })

  test('remediation packaging is offered only while remediation is ticked', async ({ page }) => {
    await page.goto('/generate')
    const packaging = page.getByRole('radiogroup', { name: 'How to package remediations' })
    await expect(packaging).toHaveCount(0)

    await page.getByRole('button', { name: /Remediation scripts/ }).click()
    await expect(packaging.getByRole('radio', { name: 'One package per section' })).toBeChecked()
    await packaging.getByRole('radio', { name: 'One package per rule' }).click()
    await expect(packaging.getByRole('radio', { name: 'One package per rule' })).toBeChecked()
    await expect(page.getByText('Intune allows 200 remediation script packages per tenant, including ones already there.')).toBeVisible()

    await page.getByRole('button', { name: /Remediation scripts/ }).click()
    await expect(packaging).toHaveCount(0)
  })
})

const platformCard = (page: Page, platformLabel: string) =>
  page.getByRole('group', { name: 'Platform' }).getByRole('button', { name: platformLabel, exact: true })

async function openCoverStep(page: Page, platformLabel = 'macOS') {
  await page.goto('/generate')
  await platformCard(page, platformLabel).click()
  await page.getByRole('button', { name: /Compliance policies/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'What should it cover?' })).toBeVisible()
}

const frameworkCard = (page: Page, name: RegExp) => page.getByTestId('framework-card').filter({ hasText: name })
const benchmarkChip = (page: Page, name: RegExp) => page.getByTestId('benchmark-chip').filter({ hasText: name })
const benchmarksSection = (page: Page) => page.getByTestId('benchmarks-section')
const mappingBox = (page: Page) => page.getByRole('group', { name: 'Mapping' })

async function chooseFramework(page: Page, name: RegExp) {
  const card = frameworkCard(page, name)
  await expect(card).toContainText(/about \d+/, { timeout: 30_000 })
  await card.click()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
}

async function chooseBenchmark(page: Page, name: RegExp) {
  const chip = benchmarkChip(page, name)
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
}

async function chooseEssentialEightMl1OnMacos(page: Page) {
  await openCoverStep(page)
  await chooseFramework(page, /ASD Information Security Manual/)
  await chooseBenchmark(page, /Essential Eight ML1/)
}

const summaryTotal = (page: Page) => page.getByTestId('scope-total')

test.describe('step 2', () => {
  test('E8 ML1 on macOS loads rules', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)

    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    const directLine = page.getByTestId('scope-summary').getByText('Map straight to a chosen control')
    await expect(directLine).toBeVisible()
    expect(Number(await directLine.locator('xpath=following-sibling::span').innerText())).toBeGreaterThan(0)

  })

  test('macOS and Windows together cover the rules of both', async ({ page }) => {
    await openCoverStep(page)
    await chooseFramework(page, /ASD Information Security Manual/)
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    const macosOnlyTotal = Number(await summaryTotal(page).innerText())

    await page.getByRole('navigation', { name: 'Generate progress' }).getByRole('button', { name: /What to create/ }).click()
    await platformCard(page, 'Windows').click()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    const ismCard = frameworkCard(page, /ASD Information Security Manual/)
    await expect(ismCard).toContainText(/about \d+ macOS or Windows rules/, { timeout: 30_000 })
    await chooseFramework(page, /CIS Windows 11/)
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(macosOnlyTotal)
    }).toPass({ timeout: 30_000 })
  })

  test('related adds rules', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    const totalBefore = Number(await summaryTotal(page).innerText())

    await mappingBox(page).getByRole('button', { name: '+ Related' }).click()

    await expect(page.getByText('Of which related')).toBeVisible()
    await expect(async () => {
      expect(Number(await summaryTotal(page).innerText())).toBeGreaterThanOrEqual(totalBefore)
    }).toPass()
  })

  // E4EIT reaches macOS rules only through related links, so its card drops to 0 when they are turned off.
  test('a chosen framework card that drops to 0 rules can still be unticked', async ({ page }) => {
    await openCoverStep(page)
    await mappingBox(page).getByRole('button', { name: '+ Related' }).click()
    const essentialsCard = frameworkCard(page, /ASD Essentials for enterprise IT/)
    await expect(essentialsCard).toContainText(/about \d+ macOS rules/, { timeout: 30_000 })
    await essentialsCard.click()
    await expect(essentialsCard).toHaveAttribute('aria-pressed', 'true')

    await mappingBox(page).getByRole('button', { name: 'Supported only' }).click()
    await expect(essentialsCard).toContainText('No macOS rules mapped yet')
    await essentialsCard.click()
    await expect(essentialsCard).toHaveCount(0)
  })

  test('frameworks then benchmarks', async ({ page }) => {
    await openCoverStep(page)

    await expect(frameworkCard(page, /NIST macOS Security Compliance Project/)).toBeVisible({ timeout: 30_000 })
    await expect(frameworkCard(page, /NIST SP 800-53 Rev\. 5/)).toBeVisible()
    await expect(frameworkCard(page, /ASD Information Security Manual/)).toBeVisible()
    await expect(benchmarksSection(page)).toHaveCount(0)

    await chooseFramework(page, /ASD Information Security Manual/)
    await expect(benchmarksSection(page)).toBeVisible()
    await expect(benchmarksSection(page).getByRole('heading', { name: 'ASD Information Security Manual' })).toBeVisible()
    await expect(benchmarksSection(page).getByTestId('benchmark-chip').filter({ hasText: /Essential Eight ML1/ })).toBeVisible()
  })

  test('hides frameworks that generate nothing', async ({ page }) => {
    await openCoverStep(page)
    await expect(frameworkCard(page, /ASD Information Security Manual/)).toBeVisible({ timeout: 30_000 })
    await expect(frameworkCard(page, /ASD Essentials for enterprise IT/)).toHaveCount(0)

    await mappingBox(page).getByRole('button', { name: '+ Related' }).click()
    await expect(frameworkCard(page, /ASD Essentials for enterprise IT/)).toBeVisible()
  })

  test('no manual counts on step 2', async ({ page }) => {
    await chooseEssentialEightMl1OnMacos(page)
    await waitForRulesToLoad(page)
    await mappingBox(page).getByRole('button', { name: '+ Related' }).click()
    expect(await page.locator('main').innerText()).not.toMatch(/manual (control|rule|count)|\d+ manual/i)
    await expect(page.getByRole('button', { name: 'Review manual controls' })).toHaveCount(0)
  })

  for (const withRelated of [false, true]) {
    test(`the breakdown adds up${withRelated ? ' with related on' : ''}`, async ({ page }) => {
      await openCoverStep(page)
      await chooseFramework(page, /NIST SP 800-53 Rev\. 5/)
      await chooseBenchmark(page, /800-53 Moderate/)
      await chooseFramework(page, /ASD Information Security Manual/)
      await chooseBenchmark(page, /Essential Eight ML1/)
      if (withRelated) await mappingBox(page).getByRole('button', { name: '+ Related' }).click()
      await waitForRulesToLoad(page)

      const summary = page.getByTestId('scope-summary')
      await expect(summary.getByText('By framework')).toBeVisible()
      await expect(async () => {
        const rowValues = await summary.getByTestId('framework-row-value').allInnerTexts()
        const overlapValues = await summary.getByTestId('overlap-row-value').allInnerTexts()
        const total = Number(await summaryTotal(page).innerText())
        const rowSum = [...rowValues, ...overlapValues].reduce((sum, text) => sum + Number(text.replace('−', '-')), 0)
        expect(rowValues.length).toBeGreaterThanOrEqual(2)
        expect(rowSum).toBe(total)
      }).toPass({ timeout: 30_000 })
    })
  }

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
    await expect(page.getByRole('button', { name: /^Review about \d+ rules$/ })).toBeVisible()

    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await chooseBenchmark(page, /CIS Level 1/)
    await waitForRulesToLoad(page)
    await expect(progress.getByText('Set values')).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { name: "Set your organisation's values" })).toBeVisible()
  })

  test('a default value can be replaced and counts as set', async ({ page }) => {
    await openCoverStep(page)
    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await chooseBenchmark(page, /CIS Level 1/)
    await waitForRulesToLoad(page)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()

    const allRulesChoice = page.getByRole('radio', { name: /All rules with values/ })
    await expect(allRulesChoice).toBeChecked({ timeout: 30_000 })
    const setByYouCount = page.getByTestId('values-count-set')
    await expect(setByYouCount).toHaveText('0')

    const firstCard = page.getByTestId('value-rule-card').first()
    await firstCard.getByRole('button', { name: 'Change' }).click()
    await firstCard.locator('input[type="text"], textarea').first().fill('30d')

    await expect(setByYouCount).toHaveText('1')
  })

  async function openValuesStepWithAllRules(page: Page) {
    await openCoverStep(page)
    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await chooseBenchmark(page, /CIS Level 1/)
    await waitForRulesToLoad(page)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('radio', { name: /All rules with values/ })).toBeChecked({ timeout: 30_000 })
  }

  const ruleCards = (page: Page) => page.getByTestId('value-rule-card')
  const openCards = (page: Page) => ruleCards(page).locator('button[aria-expanded="true"]')
  const revertIcon = (card: Locator) => card.getByRole('button', { name: 'Revert to default' })

  test('edit then collapse shows Custom', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const firstCard = ruleCards(page).first()
    const secondCard = ruleCards(page).nth(1)
    await firstCard.getByRole('button', { name: 'Change' }).click()
    await firstCard.locator('input[type="text"], textarea').first().fill('30d')

    await secondCard.getByRole('button', { name: 'Change' }).click()

    await expect(openCards(page)).toHaveCount(1)
    await expect(firstCard.getByRole('button', { name: 'Change' })).toBeVisible()
    await expect(firstCard.getByText('Custom', { exact: true })).toBeVisible()
    await expect(firstCard.getByText('30d', { exact: true })).toBeVisible()
  })

  test('toggling a header by keyboard keeps focus on it', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const header = ruleCards(page).first().locator('button[aria-expanded]')
    await header.focus()

    await page.keyboard.press('Enter')
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    await expect(header).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    await expect(header).toBeFocused()
  })

  test('clicking a value chip opens the card with the field focused', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const card = ruleCards(page).first()
    await card.getByTestId('value-chip').click()

    await expect(openCards(page)).toHaveCount(1)
    const field = card.locator('input[type="text"], textarea').first()
    await expect(field).toBeFocused()
    await page.keyboard.type('x')
    await expect(field).toHaveValue(/x$/)
  })

  test('clicking Change or the header focuses the field, keyboard keeps the header', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const firstCard = ruleCards(page).first()
    await firstCard.getByRole('button', { name: 'Change' }).click()
    await expect(firstCard.locator('input[type="text"], textarea, select').first()).toBeFocused()

    const secondCard = ruleCards(page).nth(1)
    await secondCard.locator('button[aria-expanded]').click()
    await expect(secondCard.locator('input[type="text"], textarea, select').first()).toBeFocused()
  })

  test('keyboard activation of Change or the value chip focuses the field', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const firstCard = ruleCards(page).first()
    await firstCard.getByRole('button', { name: 'Change' }).focus()
    await page.keyboard.press('Enter')
    await expect(firstCard.locator('input[type="text"], textarea, select').first()).toBeFocused()

    const secondCard = ruleCards(page).nth(1)
    await secondCard.getByTestId('value-chip').focus()
    await page.keyboard.press('Enter')
    await expect(secondCard.locator('input[type="text"], textarea, select').first()).toBeFocused()
  })

  test('preset shows its name', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const card = ruleCards(page).first()
    await card.getByRole('button', { name: 'Change' }).click()
    const presetChip = card.locator('button[aria-pressed="false"]', { hasText: /^CIS Level 1/ }).first()
    await presetChip.click()

    await card.getByRole('button', { expanded: true }).first().click()

    await expect(openCards(page)).toHaveCount(0)
    await expect(card.getByText('CIS Level 1', { exact: true })).toBeVisible()
  })

  test('revert returns to Default', async ({ page }) => {
    await openValuesStepWithAllRules(page)
    const card = ruleCards(page).first()
    await expect(revertIcon(card)).toHaveCount(0)
    await card.getByRole('button', { name: 'Change' }).click()
    await card.locator('input[type="text"], textarea').first().fill('30d')
    await expect(revertIcon(card)).toBeVisible()

    await revertIcon(card).click()

    await expect(card.getByText('Default', { exact: true })).toBeVisible()
    await expect(revertIcon(card)).toHaveCount(0)
  })

  test('filling with a framework sets every listed value that framework has', async ({ page }) => {
    await openCoverStep(page)
    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await chooseBenchmark(page, /CIS Level 1/)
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
  await chooseFramework(page, /NIST SP 800-53 Rev\. 5/)
  await chooseBenchmark(page, /800-53 Moderate/)
  await mappingBox(page).getByRole('button', { name: '+ Related' }).click()
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

// mSCP lists no macOS version for this rule, so it is only generated when included for all versions.
const NO_VERSION_UPSTREAM_ID = 'os_firewall_log_enable'
const NO_VERSION_RULE_ID = `mscp.${NO_VERSION_UPSTREAM_ID}`

// The rule's row in its own framework panel, with the panel expanded past its first rows.
async function noVersionRuleRow(page: Page) {
  const panel = page.getByTestId('scope-group').filter({ hasText: 'NIST mSCP' })
  const showAll = panel.getByRole('button', { name: /^Show all \d+ rules$/ })
  if (await showAll.isVisible()) await showAll.click()
  const row = panel.locator(`[data-testid="review-rule"][data-rule-id="${NO_VERSION_RULE_ID}"]`)
  await expect(row).toBeVisible()
  return row
}

// A framework with no benchmark chosen covers all of it, so this run includes every mSCP macOS rule.
async function reviewMscpOnMacos(page: Page) {
  await openCoverStep(page)
  await chooseFramework(page, /NIST macOS Security Compliance Project/)
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

// This rule reads HKCU, which SYSTEM cannot see for the signed-in user, so it is only generated when included anyway.
const USER_SETTING_UPSTREAM_ID = '19.5.1.1'
const USER_SETTING_RULE_ID = `lockdown_cis_windows11.${USER_SETTING_UPSTREAM_ID}`
const RUNS_AS_SYSTEM_REASON = "Runs as SYSTEM, so it can't check or change the signed-in user's setting."
const EVALUATED_AS_SYSTEM_NOTE = "Evaluated as SYSTEM: reads and changes the SYSTEM account's own user settings, not the signed-in user's."

async function reviewCisWindows11(page: Page) {
  await openCoverStep(page, 'Windows')
  await chooseFramework(page, /CIS Windows 11/)
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

async function reviewCisWindows11Remediation(page: Page, packaging: 'One package per section' | 'One package per rule', alsoCompliance = false) {
  await page.goto('/generate')
  await platformCard(page, 'Windows').click()
  if (alsoCompliance) await page.getByRole('button', { name: /Compliance policies/ }).click()
  await page.getByRole('button', { name: /Remediation scripts/ }).click()
  await page.getByRole('radiogroup', { name: 'How to package remediations' }).getByRole('radio', { name: packaging }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What should it cover?' })).toBeVisible()
  await chooseFramework(page, /CIS Windows 11/)
  await waitForRulesToLoad(page)
  await continueToReview(page)
}

async function userSettingRuleRow(page: Page) {
  const row = page.locator(`[data-testid="review-rule"][data-rule-id="${USER_SETTING_RULE_ID}"]`)
  for (const toggle of await page.locator('button[aria-expanded="false"][aria-controls]').all()) await toggle.click()
  for (const showAll of await page.getByRole('button', { name: /^Show all/ }).all()) await showAll.click()
  await expect(row).toBeVisible()
  return row
}

// Closes any open popover and moves the pointer off first, so the click opens rather than toggles it.
async function openNotePopover(page: Page, row: Locator) {
  if (await page.getByTestId('rule-note-popover').isVisible()) await page.keyboard.press('Escape')
  await page.mouse.move(0, 0)
  await expect(page.getByTestId('rule-note-popover')).toHaveCount(0)
  await row.getByTestId('rule-note-icon').click()
  await expect(page.getByTestId('rule-note-popover')).toBeVisible()
}

async function scrollHeightExcess(page: Page) {
  await page.evaluate(() => {
    document.querySelector('main')!.scrollTop = Number.MAX_SAFE_INTEGER
    window.scrollTo(0, Number.MAX_SAFE_INTEGER)
  })
  return page.evaluate(() => ({
    documentExcess: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    pageScrollY: window.scrollY,
  }))
}

test.describe('step 4', () => {
  test('review step does not scroll past the footer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await chooseEssentialEightMl1OnMacos(page)
    await waitForRulesToLoad(page)
    expect(await scrollHeightExcess(page)).toEqual({ documentExcess: 0, pageScrollY: 0 })

    await continueToReview(page)
    expect(await settledReviewTotal(page)).toBeGreaterThan(0)
    expect(await scrollHeightExcess(page)).toEqual({ documentExcess: 0, pageScrollY: 0 })
    const footerBottom = await page.locator('footer').first().evaluate((element) => element.getBoundingClientRect().bottom)
    expect(footerBottom).toBeLessThanOrEqual(800)
  })

  test('E8 ML1 macOS run downloads a zip', async ({ page }) => {
    await reviewEssentialEightMl1OnMacos(page)
    expect(await settledReviewTotal(page)).toBeGreaterThan(0)
    await expect(downloadButton(page)).toBeEnabled()

    const downloadEvent = page.waitForEvent('download')
    await downloadButton(page).click()
    const download = await downloadEvent
    expect(download.suggestedFilename()).toMatch(/^intune-toolkit-bundle-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.zip$/)
    const files = unzipSync(new Uint8Array(await readFile(await download.path())))
    const fileNames = Object.keys(files)
    expect(fileNames).toContain('manual-attestation.md')
    const report = new TextDecoder().decode(files['manual-attestation.md'])
    expect(report).toContain('Automated support:')
    expect(report).toContain('Rule content from the ASD Information Security Manual')
    expect(fileNames.some((fileName) => fileName.endsWith('-discovery.sh'))).toBe(true)
  })

  test('per-rule packaging shows the package limit warning in amber', async ({ page }) => {
    await reviewCisWindows11Remediation(page, 'One package per rule')
    expect(await settledReviewTotal(page)).toBeGreaterThan(200)

    const packageCount = page.getByTestId('remediation-package-count')
    await expect(packageCount).toContainText('Intune allows 200 remediation script packages per tenant, including ones already there.')
    await expect(packageCount).toContainText(/This creates \d+ packages\./)
    await expect(packageCount).toHaveClass(/text-warning-foreground/)
    await expect(downloadButton(page)).toBeEnabled()
  })

  test('Windows download holds compliance and remediations folders', async ({ page }) => {
    await reviewCisWindows11Remediation(page, 'One package per section', true)
    expect(await settledReviewTotal(page)).toBeGreaterThan(0)

    const downloadEvent = page.waitForEvent('download')
    await downloadButton(page).click()
    const files = unzipSync(new Uint8Array(await readFile(await (await downloadEvent).path())))
    const fileNames = Object.keys(files)
    expect(fileNames.some((fileName) => fileName.startsWith('compliance/'))).toBe(true)
    expect(fileNames.some((fileName) => fileName.startsWith('remediations/') && fileName.endsWith('/detect.ps1'))).toBe(true)
    expect(fileNames.some((fileName) => fileName.startsWith('remediations/') && fileName.endsWith('/remediate.ps1'))).toBe(true)
    expect(fileNames).toContain('remediations/README.md')
    expect(fileNames.some((fileName) => fileName.startsWith('remediations/Windows-') && fileName.includes('-to-'))).toBe(true)
  })

  test('coverage summary opens a side sheet', async ({ page }) => {
    await reviewEssentialEightMl1OnMacos(page)
    await settledReviewTotal(page)

    await expect(page.getByRole('heading', { name: 'Automatable controls' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /manual controls?/i })).toHaveCount(0)
    const openButton = page.getByRole('button', { name: /^Coverage summary · \d+ controls?$/ })
    await expect(openButton).toBeVisible()
    const controlCount = Number(/(\d+) controls?$/.exec(await openButton.innerText())?.[1])

    await openButton.click()
    const sheet = page.getByRole('dialog', { name: 'Framework controls covered' })
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText('Listed in manual-attestation.md.')
    await expect(sheet.getByRole('heading', { name: 'ASD Information Security Manual' })).toBeVisible()
    const controls = sheet.getByTestId('coverage-control')
    await expect(controls).toHaveCount(controlCount)
    await expect(controls.first()).toContainText('Covered by ')

    const firstControlId = (await controls.first().locator('span.font-mono').innerText()).trim()
    await sheet.getByRole('searchbox', { name: 'Search controls' }).fill(firstControlId)
    await expect(controls.first()).toContainText(firstControlId)
    expect(await controls.count()).toBeLessThanOrEqual(controlCount)
    await sheet.getByRole('searchbox', { name: 'Search controls' }).fill('zzz-no-such-control')
    await expect(sheet).toContainText('No controls match.')

    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  })

  test('review covering strip lists frameworks', async ({ page }) => {
    await openCoverStep(page)
    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await waitForRulesToLoad(page)
    await continueToReview(page)

    const chip = page.getByTestId('covering-chip')
    await expect(chip).toHaveCount(1)
    await expect(chip).toHaveText('NIST macOS Security Compliance Project')
    await chip.click()
    const popover = page.getByTestId('covering-popover')
    await expect(popover).toContainText('All of this framework')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)

    await chip.focus()
    await page.keyboard.press('Enter')
    await expect(popover).toContainText('All of this framework')
  })

  test('loading shows progress', async ({ page }) => {
    const heldRequests: Route[] = []
    await page.route('**/baselines/mscp/rules/*.json', (route) => {
      heldRequests.push(route)
    })
    await chooseEssentialEightMl1OnMacos(page)
    await waitForRulesToLoad(page)
    await page.getByRole('button', { name: /^Review about \d+ rules$/ }).click()

    const loading = page.getByTestId('review-loading')
    await expect(loading.getByRole('progressbar', { name: 'Loading rules…' })).toBeVisible()
    await expect(loading).toContainText(/Loading rules… \d+ of \d+/)
    await expect(page.getByTestId('checks-status')).toContainText('Running checks…')

    await page.unroute('**/baselines/mscp/rules/*.json')
    await Promise.all(heldRequests.map((route) => route.continue()))
    await expect(loading).toHaveCount(0, { timeout: 60_000 })
  })

  test('one tick includes a removed warning rule', async ({ page }) => {
    await page.addInitScript(
      ({ ruleId }) => {
        if (window.localStorage.getItem('seeded-removed-rule') !== null) return
        window.localStorage.setItem('seeded-removed-rule', '1')
        window.localStorage.setItem(
          'intune-toolkit:generate-wizard',
          JSON.stringify({
            state: {
              step: 'review',
              outputs: ['compliance'],
              platform: 'macos',
              mode: 'frameworks',
              frameworks: ['mscp'],
              benchmarks: [],
              followRelated: false,
              disabledLinkedGroups: [],
              ruleOverrides: { [ruleId]: 'exclude' },
              includeAllVersionsRuleIds: [],
              valuesFilter: null,
            },
            version: 3,
          }),
        )
      },
      { ruleId: NO_VERSION_RULE_ID },
    )
    await page.goto('/generate')
    await expect(reviewHeading(page)).toBeVisible()
    const totalBefore = await settledReviewTotal(page)
    const row = await noVersionRuleRow(page)
    const checkbox = row.getByRole('checkbox', { name: `Include ${NO_VERSION_UPSTREAM_ID}` })
    await expect(checkbox).not.toBeChecked()

    await checkbox.click()

    await expect(checkbox).toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore + 1))
    await expect(row.getByTestId('left-out-reason')).toHaveCount(0)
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

  test('note icon opens a popover', async ({ page }) => {
    await reviewNist80053ModerateWithRelatedOnMacos(page)

    const icon = page.getByTestId('rule-note-icon').first()
    await expect(icon).toBeVisible({ timeout: 15_000 })
    await icon.click()
    await expect(page.getByTestId('rule-note-popover')).toContainText('Changed in the newest release')
    await expect(page.getByRole('dialog', { name: 'Note' })).toBeVisible()
  })

  test('the with notes filter lists only rules with notes', async ({ page }) => {
    await reviewNist80053ModerateWithRelatedOnMacos(page)
    await expect(page.getByTestId('rule-note-icon').first()).toBeVisible({ timeout: 15_000 })
    const rowsWithoutNotes = page.getByTestId('review-rule').filter({ hasNot: page.getByTestId('rule-note-icon') })
    await expect(rowsWithoutNotes.first()).toBeVisible()
    const filter = page.getByRole('radiogroup', { name: 'Which rules to show' })
    await expect(filter.getByRole('radio', { name: 'All rules' })).toBeChecked()

    await filter.getByRole('radio', { name: 'With notes' }).click()

    await expect(filter.getByRole('radio', { name: 'With notes' })).toBeChecked()
    await expect(rowsWithoutNotes).toHaveCount(0)
    await expect(page.getByTestId('review-rule').first()).toBeVisible()
  })

  test('the notes and warnings counts match the rows their filters list', async ({ page }) => {
    test.setTimeout(300_000)
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'intune-toolkit:generate-wizard',
        JSON.stringify({
          state: { step: 'review', outputs: ['compliance'], platform: 'macos', mode: 'frameworks', frameworks: ['asd_ism'], benchmarks: [], followRelated: false, disabledLinkedGroups: [], ruleOverrides: {}, includeAllVersionsRuleIds: [], valuesFilter: null },
          version: 3,
        }),
      )
    })
    await page.goto('/generate')
    const checksStatus = page.getByTestId('checks-status')
    await expect(checksStatus.getByText('No problems that block the download')).toBeVisible({ timeout: 240_000 })

    const countIn = async (pattern: RegExp) => Number((await checksStatus.innerText()).match(pattern)?.[1] ?? 0)
    const notesCount = await countIn(/(\d+) rules? ha(?:s|ve) notes/)
    const warningsCount = (await countIn(/(\d+) rules? ha(?:s|ve) warnings?/)) + (await countIn(/(\d+) rules? can't be generated/))
    const filter = page.getByRole('radiogroup', { name: 'Which rules to show' })
    const showEveryRow = async () => {
      for (const toggle of await page.locator('button[aria-expanded="false"][aria-controls]').all()) await toggle.click()
      for (const showAll of await page.getByRole('button', { name: /^Show all/ }).all()) await showAll.click()
    }

    await filter.getByRole('radio', { name: 'With notes' }).click()
    await showEveryRow()
    await expect(page.getByTestId('review-rule')).toHaveCount(notesCount)

    await filter.getByRole('radio', { name: 'With warnings' }).click()
    await showEveryRow()
    await expect(page.getByTestId('review-rule')).toHaveCount(warningsCount)
  })

  test('rules mSCP lists no macOS version for show as warnings', async ({ page }) => {
    await reviewMscpOnMacos(page)
    await settledReviewTotal(page)

    await expect(page.getByTestId('rules-with-warnings')).toHaveText(/^\d+ rules have warnings$/)
    // The mSCP run's only rejected rules are the no-version ones, which can still be included, so none is a hard failure.
    await expect(page.getByTestId('cannot-generate-warning')).toHaveCount(0)
    await expect(page.getByText(/can't be generated/i)).toHaveCount(0)
    await page.getByTestId('rules-with-warnings').click()
    await expect(page.getByRole('radiogroup', { name: 'Which rules to show' }).getByRole('radio', { name: 'With warnings' })).toBeChecked()
    const rowsWithoutWarnings = page.getByTestId('review-rule').filter({ hasNot: page.locator('[aria-label^="Needs attention"]') })
    await expect(rowsWithoutWarnings).toHaveCount(0)

    const row = await noVersionRuleRow(page)
    await expect(row.getByTestId('left-out-reason')).toHaveText("Left out: mSCP doesn't list which macOS versions this rule applies to.")
    const checkbox = row.getByRole('checkbox', { name: `Include ${NO_VERSION_UPSTREAM_ID}` })
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).toBeEnabled()
    await expect(row.getByText('Compliance policy: included')).toHaveCount(0)
    await row.getByTestId('rule-note-icon').click()
    const popover = page.getByTestId('rule-note-popover')
    await expect(popover).toContainText("mSCP doesn't list which macOS versions this rule applies to, so it's left out of the download.")
    await expect(popover).not.toContainText("can't be generated")
    await expect(popover.getByRole('checkbox', { name: 'Include for all macOS versions' })).not.toBeChecked()
  })

  test('the not in the download legend line explains itself and filters the rows to those rules', async ({ page }) => {
    await reviewMscpOnMacos(page)
    await settledReviewTotal(page)
    const legendLine = page.getByRole('complementary', { name: 'Download summary' }).getByRole('button', { name: /^Not in the download \d+$/ })
    const leftOutCount = Number((await legendLine.innerText()).match(/(\d+)$/)?.[1])
    expect(leftOutCount).toBeGreaterThan(0)

    await legendLine.hover()
    await expect(page.getByRole('tooltip')).toContainText(/have no macOS version listed|has no macOS version listed/)

    await legendLine.click()
    const filter = page.getByRole('radiogroup', { name: 'Which rules to show' })
    await expect(filter.getByRole('radio', { name: 'Not in download' })).toBeChecked()
    for (const toggle of await page.locator('button[aria-expanded="false"][aria-controls]').all()) await toggle.click()
    for (const showAll of await page.getByRole('button', { name: /^Show all/ }).all()) await showAll.click()
    await expect(page.getByTestId('review-rule')).toHaveCount(leftOutCount)
    await expect(page.getByTestId('rules-with-notes')).toHaveText(/^\d+ rules? ha(s|ve) notes$/)
    await page.getByTestId('rules-with-notes').click()
    await expect(page.getByRole('radiogroup', { name: 'Which rules to show' }).getByRole('radio', { name: 'With notes' })).toBeChecked()
  })

  test('include for all macOS versions adds the rule', async ({ page }) => {
    await reviewMscpOnMacos(page)
    const totalBefore = await settledReviewTotal(page)
    await page.getByRole('radiogroup', { name: 'Which rules to show' }).getByRole('radio', { name: 'With warnings' }).click()
    const row = await noVersionRuleRow(page)
    const checkbox = row.getByRole('checkbox', { name: `Include ${NO_VERSION_UPSTREAM_ID}` })
    const popover = page.getByTestId('rule-note-popover')

    await checkbox.click()

    await expect(checkbox).toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore + 1))
    await expect(row.getByText('Compliance policy: included')).toHaveCount(1)
    await expect(row.getByTestId('left-out-reason')).toHaveCount(0)
    await openNotePopover(page, row)
    await expect(popover).toContainText('Included for all macOS versions. It may not behave correctly on every version.')

    const downloadEvent = page.waitForEvent('download')
    await downloadButton(page).click()
    const files = unzipSync(new Uint8Array(await readFile(await (await downloadEvent).path())))
    const generatedText = Object.entries(files)
      .filter(([fileName]) => fileName.endsWith('-discovery.sh') || fileName.endsWith('-rules.json'))
      .map(([, bytes]) => new TextDecoder().decode(bytes))
      .join('\n')
    expect(generatedText).toContain(NO_VERSION_UPSTREAM_ID)

    await openNotePopover(page, row)
    await popover.getByRole('button', { name: 'Leave out again' }).click()
    await expect(checkbox).not.toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore))

    await openNotePopover(page, row)
    await popover.getByRole('checkbox', { name: 'Include for all macOS versions' }).click()
    await expect(checkbox).toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore + 1))
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await checkbox.click()
    await expect(checkbox).not.toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore))
  })

  test('HKCU rule shows a warning and Include anyway adds it', async ({ page }) => {
    await reviewCisWindows11(page)
    const totalBefore = await settledReviewTotal(page)
    await page.getByRole('radiogroup', { name: 'Which rules to show' }).getByRole('radio', { name: 'With warnings' }).click()
    const row = await userSettingRuleRow(page)
    const checkbox = row.getByRole('checkbox', { name: `Include ${USER_SETTING_UPSTREAM_ID}` })
    const popover = page.getByTestId('rule-note-popover')

    await expect(row.getByTestId('left-out-reason')).toHaveText(`Left out: ${RUNS_AS_SYSTEM_REASON}`)
    await expect(checkbox).not.toBeChecked()
    await openNotePopover(page, row)
    await expect(popover).toContainText(RUNS_AS_SYSTEM_REASON)
    await expect(popover).not.toContainText("can't be generated")
    await popover.getByRole('checkbox', { name: 'Include anyway' }).click()

    await expect(checkbox).toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore + 1))
    await expect(row.getByTestId('left-out-reason')).toHaveCount(0)
    await openNotePopover(page, row)
    await expect(popover).toContainText(EVALUATED_AS_SYSTEM_NOTE)

    const downloadEvent = page.waitForEvent('download')
    await downloadButton(page).click()
    const files = unzipSync(new Uint8Array(await readFile(await (await downloadEvent).path())))
    const rulesJsonText = Object.entries(files)
      .filter(([fileName]) => fileName.endsWith('-rules.json'))
      .map(([, bytes]) => new TextDecoder().decode(bytes))
      .join('\n')
    expect(rulesJsonText).toContain(EVALUATED_AS_SYSTEM_NOTE)

    await openNotePopover(page, row)
    await popover.getByRole('button', { name: 'Leave out again' }).click()
    await expect(checkbox).not.toBeChecked()
    await expect(reviewTotal(page)).toHaveText(String(totalBefore))
  })

  test('macOS and Windows with the ISM show one list with platform pills, narrowed by the Platform filter', async ({ page }) => {
    // The ISM maps only to macOS rules today, so CIS Windows 11 brings the Windows ones; together they load a large set.
    test.setTimeout(300_000)
    await page.goto('/generate')
    await platformCard(page, 'macOS').click()
    await platformCard(page, 'Windows').click()
    await page.getByRole('button', { name: /Compliance policies/ }).click()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await chooseFramework(page, /ASD Information Security Manual/)
    await chooseFramework(page, /CIS Windows 11/)
    await waitForRulesToLoad(page)
    await continueToReview(page)
    await settledReviewTotal(page)

    await expect(page.getByTestId('review-platform')).toHaveText(['macOS', 'Windows'])
    const rows = page.getByTestId('review-rule')
    const ruleIds = await rows.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-rule-id')))
    expect(new Set(ruleIds).size).toBe(ruleIds.length)
    const windowsPill = page.getByTestId('platform-pill').filter({ hasText: /^Windows$/ })
    const macosPill = page.getByTestId('platform-pill').filter({ hasText: /^macOS$/ })
    await expect(rows.filter({ has: windowsPill }).first()).toBeVisible()
    await expect(rows.filter({ has: macosPill }).first()).toBeVisible()
    const rowsWithoutWindows = rows.filter({ hasNot: windowsPill })
    expect(await rowsWithoutWindows.count()).toBeGreaterThan(0)

    await page.getByRole('combobox', { name: 'Platform' }).selectOption({ label: 'Windows' })

    await expect(rowsWithoutWindows).toHaveCount(0)
    await expect(rows.first()).toBeVisible()
    await expect(rows.first().getByTestId('platform-pill').filter({ hasText: /^Windows$/ })).toBeVisible()
  })

  test('the review lists the resources each platform builds, collapsed until opened', async ({ page }) => {
    test.setTimeout(300_000)
    await reviewIsmAndCisWindows(page, [/Compliance policies/, /Remediation scripts/])
    await settledReviewTotal(page)

    const toggle = page.getByRole('button', { name: 'Resources by platform' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByTestId('resource-breakdown-platform')).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')

    const windowsGroup = page.getByTestId('resource-breakdown-platform').filter({ hasText: 'Windows' })
    await expect(windowsGroup).toContainText(/\d+ remediation packages?/)
    await expect(windowsGroup).toContainText(/\d+ compliance policies|1 compliance policy/)
    const macosGroup = page.getByTestId('resource-breakdown-platform').filter({ hasText: 'macOS' })
    await expect(macosGroup).toContainText(/\d+ compliance polic(y|ies)/)
    await expect(macosGroup).not.toContainText('remediation package')
  })

  test('a platform that builds nothing for the chosen outputs says so in the resource breakdown', async ({ page }) => {
    test.setTimeout(300_000)
    // The ISM has no remediation rules, so only CIS Windows 11 is offered; macOS stays chosen but builds nothing.
    await reviewIsmAndCisWindows(page, [/Remediation scripts/], [/CIS Windows 11/])
    await settledReviewTotal(page)

    await page.getByRole('button', { name: 'Resources by platform' }).click()
    const macosGroup = page.getByTestId('resource-breakdown-platform').filter({ hasText: 'macOS' })
    await expect(macosGroup).toContainText('Nothing to build for the chosen outputs')
    const windowsGroup = page.getByTestId('resource-breakdown-platform').filter({ hasText: 'Windows' })
    await expect(windowsGroup).toContainText(/\d+ remediation packages?/)
  })

  test('pressing a review rule title opens its details pane', async ({ page }) => {
    await reviewMscpOnMacos(page)
    await settledReviewTotal(page)
    const firstRow = page.getByTestId('review-rule').first()
    const titleButton = firstRow.getByRole('button', { name: await firstRow.getByTestId('review-rule-title').innerText() })

    await titleButton.click()
    const pane = page.getByRole('dialog')
    await expect(pane).toBeVisible()
    await expect(pane.getByRole('heading', { name: 'Review notes' })).toBeVisible()
    await expect(pane.getByRole('heading', { name: 'Check', exact: true })).toBeVisible()
    await expect(pane).toContainText(await firstRow.getAttribute('data-rule-id').then((ruleId) => ruleId!.replace(/^mscp\./, '')))

    await page.keyboard.press('Escape')
    await expect(pane).toHaveCount(0)
    await expect(titleButton).toBeFocused()
  })

  test("a HKCU warning rule's pane shows the SYSTEM warning", async ({ page }) => {
    await reviewCisWindows11(page)
    await settledReviewTotal(page)
    await page.getByRole('radiogroup', { name: 'Which rules to show' }).getByRole('radio', { name: 'With warnings' }).click()
    const row = await userSettingRuleRow(page)

    await row.getByTestId('review-rule-title').click()
    const pane = page.getByRole('dialog')
    await expect(pane.getByRole('heading', { name: 'Review notes' })).toBeVisible()
    await expect(pane).toContainText(RUNS_AS_SYSTEM_REASON)
    await expect(pane).toContainText('Left out of the download.')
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

  test('progress steps jump back', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/generate')
    const progress = page.getByRole('navigation', { name: 'Generate progress' })
    await expect(progress.locator('[aria-disabled="true"]').filter({ hasText: 'Review & download' })).toBeVisible()
    await expect(progress.getByRole('button', { name: /Review & download/ })).toHaveCount(0)

    await reviewEssentialEightMl1OnMacos(page)
    await progress.getByRole('button', { name: /What to create/ }).click()
    await expect(page.getByRole('button', { name: /Compliance policies/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(progress.locator('[aria-current="step"]').filter({ hasText: 'What to create' })).toBeVisible()

    await progress.getByRole('button', { name: /Review & download/ }).click()
    await expect(reviewHeading(page)).toBeVisible()
  })

  test('narrow progress opens a list of steps to jump back', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await reviewEssentialEightMl1OnMacos(page)
    await page.getByRole('button', { name: /^Step \d of \d/ }).click()
    await page.getByRole('button', { name: /What to cover/ }).click()
    await expect(page.getByRole('heading', { name: 'What should it cover?' })).toBeVisible()
  })
})

test.describe('step 4 value popover', () => {
  async function reviewMscpCisLevel1OnMacos(page: Page) {
    await openCoverStep(page)
    await chooseFramework(page, /NIST macOS Security Compliance Project/)
    await chooseBenchmark(page, /CIS Level 1/)
    await waitForRulesToLoad(page)
    await continueToReview(page)
    await expect(page.getByTestId('review-loading')).toHaveCount(0, { timeout: 60_000 })
    await page.getByRole('button', { name: /^Show all \d+ rules$/ }).first().click()
  }

  const valuePopover = (page: Page) => page.getByTestId('review-value-popover')
  const firstRowWithValue = (page: Page) => page.getByTestId('review-rule').filter({ has: page.getByTestId('value-chip') }).first()

  test('change on the review step edits the value in place', async ({ page }) => {
    await reviewMscpCisLevel1OnMacos(page)
    const row = firstRowWithValue(page)
    await row.getByRole('button', { name: 'Change' }).click()

    await expect(valuePopover(page)).toBeVisible()
    const field = valuePopover(page).locator('input[type="text"], textarea').first()
    await expect(field).toBeFocused()
    await field.fill('30d')
    await page.getByRole('heading', { name: 'Review & download' }).click()

    await expect(valuePopover(page)).toHaveCount(0)
    await expect(row.getByTestId('value-chip')).toHaveText('30d')
    await expect(row.getByText('Custom', { exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: 'Change' })).toBeFocused()
  })

  test('revert in the review popover restores the default', async ({ page }) => {
    await reviewMscpCisLevel1OnMacos(page)
    const row = firstRowWithValue(page)
    await expect(row.getByText('Default', { exact: true })).toBeVisible()
    await row.getByRole('button', { name: 'Change' }).click()
    await valuePopover(page).locator('input[type="text"], textarea').first().fill('30d')
    await expect(row.getByText('Custom', { exact: true })).toBeVisible()

    await valuePopover(page).getByRole('button', { name: 'Revert to default' }).click()

    await expect(row.getByText('Default', { exact: true })).toBeVisible()
    await expect(valuePopover(page).getByRole('button', { name: 'Revert to default' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(valuePopover(page)).toHaveCount(0)
  })
})

async function reviewIsmAndCisWindows(page: Page, outputNames: RegExp[], frameworkNames: RegExp[] = [/ASD Information Security Manual/, /CIS Windows 11/]) {
  await page.goto('/generate')
  await platformCard(page, 'macOS').click()
  await platformCard(page, 'Windows').click()
  for (const outputName of outputNames) await page.getByRole('button', { name: outputName }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  for (const frameworkName of frameworkNames) await chooseFramework(page, frameworkName)
  await waitForRulesToLoad(page)
  await continueToReview(page)
}
