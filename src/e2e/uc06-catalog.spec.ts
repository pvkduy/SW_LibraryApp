import { expect, test, type Page } from '@playwright/test'

test.describe.configure({ mode: 'serial' })

const STUDENT_EMAIL = 'student@shelfhelp.edu.vn'
const PASSWORD = 'Password123!'

async function signIn(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible()
  await page.getByPlaceholder('e.g. reader@campus.edu or 80921').fill(STUDENT_EMAIL)
  await page.getByPlaceholder('••••••••••••').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page.locator('.sh-book-card').first()).toBeVisible({ timeout: 30_000 })
}

async function titles(page: Page) {
  return page.locator('.sh-book-grid .sh-book-title').allTextContents()
}

async function search(page: Page, value: string) {
  const input = page.getByLabel('Search books, authors, ISBN')
  await input.fill(value)
  await page.waitForTimeout(400)
  await expect(page.getByText(`Results for "${value}"`, { exact: false })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('TC-UC06-01 unaccented Vietnamese search returns three ranked books', async ({ page }) => {
  await search(page, 'hoa')
  const resultTitles = await titles(page)
  expect(resultTitles).toContain('Hóa học đại cương')
  expect(resultTitles).toContain('Họa tiết dân tộc')
  expect(resultTitles).toContain('Hoa văn Việt Nam')
  expect(resultTitles[0]).toBe('Hoa văn Việt Nam')
})

test('TC-UC06-02 accented Vietnamese search prioritizes exact diacritics', async ({ page }) => {
  await search(page, 'hóa')
  const resultTitles = await titles(page)
  expect(resultTitles[0]).toBe('Hóa học đại cương')
})

test('TC-UC06-03 author search is diacritic-insensitive', async ({ page }) => {
  await search(page, 'nguyen')
  await expect(page.locator('.sh-book-grid .sh-book-card').filter({ hasText: 'Hóa học đại cương' })).toBeVisible()
})

test('TC-UC06-04 ISBN search strips hyphens and returns Clean Code first', async ({ page }) => {
  await search(page, '978-0-13-235088-4')
  expect((await titles(page))[0]).toBe('Clean Code')
})

test('TC-UC06-05 category change resets an incompatible field filter', async ({ page }) => {
  await page.getByRole('tab', { name: 'Computer Science' }).click()
  await page.getByRole('button', { name: 'Filter results' }).click()
  await page.locator('#flt-field').selectOption('Software Engineering')
  await expect(page.locator('.sh-book-grid')).toContainText('Clean Code')

  await page.getByRole('tab', { name: 'Natural Sciences' }).click()
  await expect(page.locator('#flt-field')).toHaveValue('')
  await expect(page.locator('#flt-field option')).not.toContainText(['Software Engineering'])
})

test('TC-UC06-06 combined filters, sort, and URL state are applied', async ({ page }) => {
  await page.getByRole('button', { name: 'Filter results' }).click()
  await page.locator('#flt-collection').selectOption('standard')
  await page.locator('#flt-language').selectOption('English')
  await page.locator('label').filter({ hasText: 'Available now only' }).locator('input').check()
  await page.getByLabel('Sort books').selectOption('rating')
  await page.waitForTimeout(350)

  await expect(page).toHaveURL(/collection=standard/)
  await expect(page).toHaveURL(/language=English/)
  await expect(page).toHaveURL(/available=1/)
  await expect(page).toHaveURL(/sort=rating/)
  const cards = page.locator('.sh-book-grid .sh-book-card')
  await expect(cards.first()).toBeVisible()
  const cardTexts = await cards.allTextContents()
  expect(cardTexts.every((text) => !text.includes('Premium'))).toBeTruthy()
})

test('TC-UC06-07 no-match state exposes all UC remediation actions', async ({ page }) => {
  await search(page, 'zzzznonexistentbook999')
  await expect(page.getByText('No books matched your search criteria.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clear All Filters' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ask ShelfHelp AI' })).toBeVisible()
  await page.getByRole('button', { name: 'Suggest a New Book' }).click()
  await expect(page.locator('#sug-title')).toHaveValue('zzzznonexistentbook999')
})

test('TC-UC06-08 detail view shows metadata, shelf coordinates, and stock', async ({ page }) => {
  await search(page, '9780735211292')
  await page.locator('.sh-book-grid .sh-book-card').first().click()
  await expect(page.locator('.sh-detail-title')).toHaveText('Atomic Habits')
  await expect(page.getByText('9780735211292', { exact: true })).toBeVisible()
  await expect(page.getByText('Floor 1 • Shelf A2 (North Wing)', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Available for Loan', { exact: true })).toBeVisible()
})

test('TC-UC06-09 context-sensitive action differs for available and unavailable books', async ({ page }) => {
  await search(page, '9780441172719')
  await page.locator('.sh-book-grid .sh-book-card').first().click()
  await expect(page.locator('.sh-sticky-bar').getByRole('button', { name: /Add to Cart|View in Cart/ })).toBeEnabled()

  await page.getByRole('button', { name: 'Back to catalog' }).click()
  await search(page, '9780132350884')
  await page.locator('.sh-book-grid .sh-book-card').first().click()
  await expect(page.locator('.sh-sticky-bar').getByRole('button', { name: 'Reserve Book' })).toBeVisible()
})

test('TC-UC06-10 draft books stay hidden from student search and detail', async ({ page }) => {
  await search(page, 'UC06 Draft Hidden Fixture')
  await expect(page.getByText('No books matched your search criteria.')).toBeVisible()
  await expect(page.getByText('UC06 Draft Hidden Fixture', { exact: true })).toHaveCount(0)
})
