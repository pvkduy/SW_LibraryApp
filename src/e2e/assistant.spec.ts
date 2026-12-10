import { expect, test, type Page } from '@playwright/test'

/**
 * UC-17 / Spec 012-assistant Playwright E2E suite (TS-56, TS-57).
 *
 * Intercepts `chat-send` for deterministic CI verification of:
 *   - Floating ShelfHelp AI entry from Discover
 *   - 1,000-character input limit (counter turns red, Send disabled)
 *   - Grounded recommendation card rendering (no level tag, real shelf/availability, Option A actions)
 *   - Degraded LLM fallback notice ("AI explanations are unavailable")
 *   - No-match fallback CTA navigating to `/suggestions` with prefilled context
 *   - 429 RATE_LIMITED banner preserving typed input text
 */

const STUDENT_EMAIL = 'student@shelfhelp.edu.vn'
const STUDENT_PASSWORD = 'Password123!'

function watchProblems(page: Page) {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    if (text.startsWith('Failed to load resource')) return
    if (text.startsWith('[vite]')) return
    problems.push(`console: ${text}`)
  })
  return problems
}

async function signInAndOpenAssistant(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome Back')
  await page.getByPlaceholder('e.g. reader@campus.edu or 80921').fill(STUDENT_EMAIL)
  await page.getByPlaceholder('••••••••••••').fill(STUDENT_PASSWORD)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page.locator('.sh-book-card .sh-book-title').first()).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: /ShelfHelp AI/i }).click()
  await expect(page.getByRole('heading', { name: /Ask ShelfHelp AI/i })).toBeVisible({ timeout: 15_000 })
}

test('TS-56 & TS-57: char limit, grounded recommendations, fallback, no-match suggestion, and rate limit', async ({
  page,
}) => {
  const problems = watchProblems(page)
  await signInAndOpenAssistant(page)

  const textarea = page.getByLabel('Message ShelfHelp AI')
  const sendBtn = page.getByRole('button', { name: 'Send message' })

  // 1. 1,001 characters blocks send with warning counter (FR-AI-01, UC-17 §2.2.3)
  await textarea.fill('a'.repeat(1001))
  await expect(page.locator('.sh-ai-char-counter.over')).toContainText('1,001 / 1,000 characters')
  await expect(sendBtn).toBeDisabled()

  // 2. Grounded recommendation response with live availability & Option A actions (TS-56)
  let callCount = 0
  await page.route('**/functions/v1/chat-send', async (route) => {
    const postData = route.request().postDataJSON?.()
    if (postData?.check_only) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          rate_limit: { hour_used: 0, hour_limit: 20, day_used: 0, day_limit: 100, reset_at: null },
        }),
      })
      return
    }

    callCount++
    if (callCount === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          chat: {
            id: '11111111-2222-3333-4444-555555555555',
            title: 'HCI cognitive load books',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86400_000 * 30).toISOString(),
          },
          user_message: {
            id: 'msg-u-1',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'user',
            text: 'Books on HCI and cognitive load',
            book_ids: [],
            metadata: {},
            created_at: new Date().toISOString(),
          },
          assistant_message: {
            id: 'msg-a-1',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'assistant',
            text: 'Here are relevant titles in our library catalog for HCI and cognitive load.',
            book_ids: ['book-avail-1', 'book-unavail-2'],
            metadata: {
              reading_order: 'Start with The Design of Everyday Things, then explore Designing Data-Intensive Applications.',
              recommendations: [
                { book_id: 'book-avail-1', reason: 'Foundational coverage of cognitive affordances and user mental models.', similarity: 0.96 },
                { book_id: 'book-unavail-2', reason: 'Explores reliable system representations and mental models.', similarity: 0.89 },
              ],
              degraded_mode: null,
              no_match: false,
              suggestion_prefill: null,
            },
            created_at: new Date().toISOString(),
          },
          books: [
            {
              id: 'book-avail-1',
              title: 'The Design of Everyday Things',
              authors: ['Don Norman'],
              category: 'Design',
              shelf_location: 'Floor 2 • Shelf DS-01',
              cover_path: null,
              total_copies: 3,
              available_copies: 2,
              status: 'active',
            },
            {
              id: 'book-unavail-2',
              title: 'Designing Data-Intensive Applications',
              authors: ['Martin Kleppmann'],
              category: 'Systems',
              shelf_location: 'Floor 2 • Shelf CS-04',
              cover_path: null,
              total_copies: 2,
              available_copies: 0,
              status: 'active',
            },
          ],
          rate_limit: { hour_used: 1, hour_limit: 20, day_used: 1, day_limit: 100, reset_at: null },
        }),
      })
      return
    }

    if (callCount === 2) {
      // Degraded LLM outage fallback (FR-AI-07, TS-57)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          chat: {
            id: '11111111-2222-3333-4444-555555555555',
            title: 'HCI cognitive load books',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86400_000 * 30).toISOString(),
          },
          user_message: {
            id: 'msg-u-2',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'user',
            text: 'More systems books',
            book_ids: [],
            metadata: {},
            created_at: new Date().toISOString(),
          },
          assistant_message: {
            id: 'msg-a-2',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'assistant',
            text: 'AI explanations are unavailable — here are the top matching books from our library catalog.',
            book_ids: ['book-avail-1'],
            metadata: {
              reading_order: null,
              recommendations: [{ book_id: 'book-avail-1', reason: '', similarity: 0.82 }],
              degraded_mode: 'llm_unavailable',
              no_match: false,
              suggestion_prefill: null,
            },
            created_at: new Date().toISOString(),
          },
          books: [
            {
              id: 'book-avail-1',
              title: 'The Design of Everyday Things',
              authors: ['Don Norman'],
              category: 'Design',
              shelf_location: 'Floor 2 • Shelf DS-01',
              cover_path: null,
              total_copies: 3,
              available_copies: 2,
              status: 'active',
            },
          ],
          rate_limit: { hour_used: 2, hour_limit: 20, day_used: 2, day_limit: 100, reset_at: null },
        }),
      })
      return
    }

    if (callCount === 3) {
      // No-match fallback offering UC-16 suggestion (TS-56, UC-17 §2.2.1)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          chat: {
            id: '11111111-2222-3333-4444-555555555555',
            title: 'HCI cognitive load books',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86400_000 * 30).toISOString(),
          },
          user_message: {
            id: 'msg-u-3',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'user',
            text: 'Quantum underwater basket weaving',
            book_ids: [],
            metadata: {},
            created_at: new Date().toISOString(),
          },
          assistant_message: {
            id: 'msg-a-3',
            chat_id: '11111111-2222-3333-4444-555555555555',
            role: 'assistant',
            text: 'The library currently does not have specialized holdings covering this specific subtopic.',
            book_ids: [],
            metadata: {
              reading_order: null,
              recommendations: [],
              degraded_mode: null,
              no_match: true,
              suggestion_prefill: {
                title: 'Quantum underwater basket weaving',
                reason: 'Requested via ShelfHelp AI research assistant',
              },
            },
            created_at: new Date().toISOString(),
          },
          books: [],
          rate_limit: { hour_used: 3, hour_limit: 20, day_used: 3, day_limit: 100, reset_at: null },
        }),
      })
      return
    }

    // Rate limit 429 preserving user input (TS-57, UC-17 §2.2.2)
    await route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          reason: 'RATE_LIMITED',
          message: 'Hourly message limit reached (20/20).',
          details: {
            hour_used: 20,
            hour_limit: 20,
            day_used: 20,
            day_limit: 100,
            reset_at: new Date(Date.now() + 15 * 60_000).toISOString(),
          },
        },
      }),
    })
  })

  await textarea.fill('Books on HCI and cognitive load')
  await expect(sendBtn).toBeEnabled()
  await sendBtn.click()

  await expect(page.getByRole('button', { name: 'The Design of Everyday Things' })).toBeVisible()
  await expect(page.getByText('Available (2 of 3 copies)')).toBeVisible()
  await expect(page.getByText('Shelf: Floor 2 • Shelf DS-01')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add to Cart' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reserve' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Book Details' }).first()).toBeVisible()

  // 3. Degraded LLM notice still shows book cards
  await textarea.fill('More systems books')
  await sendBtn.click()
  await expect(page.getByText(/AI explanations are unavailable/i).first()).toBeVisible()

  // 4. No-match shows suggestion CTA
  await textarea.fill('Quantum underwater basket weaving')
  await sendBtn.click()
  await expect(page.getByRole('button', { name: /Suggest a new book to the library/i })).toBeVisible()

  // 5. Rate limit shows persistent alert, preserves typed input, and disables sending without animation
  await textarea.fill('Preserve my query please')
  await sendBtn.click()
  await expect(page.getByRole('alert')).toContainText('Hourly message limit reached (20/20)')
  await expect(textarea).toHaveValue('Preserve my query please')
  await expect(sendBtn).toBeDisabled()
  expect(callCount).toBe(4)

  // Editing input keeps the persistent limit alert visible and Enter does not trigger a send animation
  await textarea.fill('Blocked locally at 20/20')
  await textarea.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Hourly message limit reached (20/20)')
  await expect(textarea).toHaveValue('Blocked locally at 20/20')
  await expect(sendBtn).toBeDisabled()
  await expect(page.locator('.sh-ai-typing')).toHaveCount(0)
  await expect(page.locator('.sh-ai-bubble-user', { hasText: 'Blocked locally at 20/20' })).toHaveCount(0)
  expect(callCount).toBe(4)

  // 6. No-match CTA redirects to /suggestions with prefilled title
  await page.getByRole('button', { name: /Suggest a new book to the library/i }).click()
  await expect(page.getByRole('heading', { name: /Procurement Suggestion/i })).toBeVisible()
  await expect(page.getByLabel(/Book Title/i)).toHaveValue('Quantum underwater basket weaving')

  expect(problems).toEqual([])
})
