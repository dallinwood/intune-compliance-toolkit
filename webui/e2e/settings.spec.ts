import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { ALL_RULES_PATH } from './locations'

const settingsButton = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true })
const settingsPanel = (page: Page) => page.getByRole('dialog', { name: 'Settings' })

async function openSettings(page: Page) {
  await settingsButton(page).click()
  await expect(settingsPanel(page)).toBeVisible()
}

test('header has no Generate button but keeps the Generate tab', async ({ page }) => {
  await page.goto(ALL_RULES_PATH)
  await expect(settingsButton(page)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('banner').getByRole('button', { name: 'Generate' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Generate' })).toBeVisible()
})

test('settings exports and imports the settings file', async ({ page }) => {
  await page.addInitScript(() => {
    const ref = { id: 'mscp.os_gatekeeper_enable', path: 'mscp/rules/os_gatekeeper_enable.json' }
    const selections = { [ref.id]: { ref, enabled: true, odvValues: {} } }
    window.localStorage.setItem('intune-toolkit:selections', JSON.stringify({ state: { selections }, version: 3 }))
  })
  await page.goto(ALL_RULES_PATH)
  await expect(page.getByText('1 selected')).toBeVisible({ timeout: 15_000 })

  await openSettings(page)
  const downloadEvent = page.waitForEvent('download')
  await settingsPanel(page).getByRole('button', { name: 'Export', exact: true }).click()
  const exportedPath = await (await downloadEvent).path()
  const exported = JSON.parse(await readFile(exportedPath, 'utf8')) as { selections: unknown[] }
  expect(exported.selections).toHaveLength(1)

  await page.getByRole('button', { name: 'Clear selection' }).click()
  await expect(page.getByText('0 selected')).toBeVisible()
  await openSettings(page)
  await page.locator('input[type="file"]').setInputFiles(exportedPath)
  await expect(page.getByText('1 selected')).toBeVisible()
})

test('rows per page persists across a reload and stays out of the URL', async ({ page }) => {
  await page.goto(ALL_RULES_PATH)
  await openSettings(page)
  await settingsPanel(page).getByRole('radio', { name: '25', exact: true }).click()
  await expect(settingsPanel(page).getByRole('radio', { name: '25', exact: true })).toBeChecked()
  await page.keyboard.press('Escape')

  await page.reload()
  await expect(page.getByText(/^Page 1 of \d+$/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('rule-table').locator('table tbody tr')).toHaveCount(25)
  expect(new URL(page.url()).searchParams.has('size')).toBe(false)
  await expect(page.getByLabel('Rules per page')).toHaveCount(0)
})

test('appearance can follow the system colour scheme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(ALL_RULES_PATH)
  const htmlElement = page.locator('html')
  await openSettings(page)

  await settingsPanel(page).getByRole('radio', { name: 'Dark' }).click()
  await expect(htmlElement).toHaveClass(/\bdark\b/)

  await settingsPanel(page).getByRole('radio', { name: 'Match system' }).click()
  await expect(htmlElement).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(htmlElement).toHaveClass(/\bdark\b/)
})
