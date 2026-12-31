// Deployed staging with its real Kinde, API and mail (ADR 0020 §8), as one user
// from sign-up to deletion. `npm run test:smoke`.
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openSaveMenuItem, submitNewSave } from '../testing/save-journey'
import { openMailbox } from './testing/mailbox'
import { SESSION_FILE } from './testing/smoke-session'

const APP = 'https://staging.fmsquad.app'
const API = 'https://api.staging.fmsquad.app'
const AUTH = 'https://auth.staging.fmsquad.app'

const env = (name: string): string => {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Set ${name}: see .github/workflows/staging-smoke.yml.`)
  }
  return value
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Leaves for Kinde by one of the header's two buttons. Gives the `state` it was sent. */
const leaveForKinde = async (page: Page, by: 'Create an account' | 'I have an account') => {
  const authRequest = page.waitForRequest((request) =>
    request.url().startsWith(`${AUTH}/oauth2/auth?`),
  )
  await button(page, 'Sign in').click()
  await button(page, by).click()
  const state = new URL((await authRequest).url()).searchParams.get('state')!
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible()
  return state
}

/** Answers Kinde's password and code pages, in whichever order they come, until it returns to the app. */
const finishAtKinde = async (page: Page, password: string, nextCode: () => Promise<string>) => {
  // A field already answered can still be there while the next page loads.
  const passwords = page.locator('input[type=password]:not([data-answered]):visible')
  const code = page
    .locator('input:is([autocomplete=one-time-code], [name*=code]):not([data-answered]):visible')
    .first()
  const returned = () => new URL(page.url()).origin === APP
  for (;;) {
    await expect
      .poll(async () => returned() || (await passwords.count()) > 0 || (await code.count()) > 0)
      .toBe(true)
    if (returned()) {
      return
    }
    const fields = (await passwords.count()) > 0 ? await passwords.all() : [code]
    const answer = (await passwords.count()) > 0 ? password : await nextCode()
    // Last first: marking one takes it out of the locator, which would move the rest up.
    for (const field of fields.reverse()) {
      await field.fill(answer)
      await field.evaluate((input) => input.setAttribute('data-answered', ''))
    }
    await page.locator('button[type=submit]:visible').first().click()
  }
}

test.beforeEach(async ({ context, page }) => {
  // Only on the app's own requests: Kinde and the API must never see them. Not
  // `context.route`: it skips Kinde's redirects back to the app, and Access sets
  // no cookie for a service token that would let those in.
  const token = {
    'CF-Access-Client-Id': env('CF_ACCESS_CLIENT_ID'),
    'CF-Access-Client-Secret': env('CF_ACCESS_CLIENT_SECRET'),
  }
  const cdp = await context.newCDPSession(page)
  cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
    const headers = Object.entries({ ...request.headers, ...token }).map(([name, value]) => ({
      name,
      value,
    }))
    // It rejects for a request the page has since dropped.
    cdp.send('Fetch.continueRequest', { requestId, headers }).catch(() => {})
  })
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${APP}/*` }] })
  // The app keeps its access token in memory only, so it is read off its calls.
  context.on('request', (request) => {
    const { authorization } = request.headers()
    if (request.url().startsWith(`${API}/`) && authorization) {
      mkdirSync(path.dirname(SESSION_FILE), { recursive: true })
      writeFileSync(SESSION_FILE, authorization)
    }
  })
})

test('a new user signs up, uploads a save, edits it, signs out and deletes the account', async ({
  page,
}) => {
  const email = `smoke-${randomUUID()}@${env('SMOKE_MAIL_DOMAIN')}`
  const password = `Aa1!${randomUUID()}`
  const { nextCode } = openMailbox(email, env('RESEND_API_KEY'))

  await page.goto(APP)
  await page.getByLabel('Save name').fill('Smoke')
  await submitNewSave(page, { handBuilt: {} })
  await expect(page).toHaveURL(`${APP}/`)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(page).toHaveURL(`${APP}/squad`)

  await test.step('a cancelled sign-in returns to the page it left', async () => {
    const state = await leaveForKinde(page, 'I have an account')
    // Kinde's page has no cancel button, so this is the answer it would send.
    await page.goto(
      `${APP}/auth/callback?${new URLSearchParams({ error: 'access_denied', state })}`,
    )
    await expect(page.getByRole('alert')).toContainText("Sign-in didn't complete.")
    await expect(page).toHaveURL(`${APP}/squad`)
  })

  await test.step('sign up', async () => {
    await leaveForKinde(page, 'Create an account')
    await page.getByRole('textbox', { name: 'First name' }).fill('Smoke')
    await page.getByRole('textbox', { name: 'Last name' }).fill('Test')
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await button(page, 'Create your account').click()
    await finishAtKinde(page, password, nextCode)
    await expect(page).toHaveURL(`${APP}/squad`)
  })

  await test.step('upload the save', async () => {
    const prompt = page.getByRole('alertdialog', { name: 'Upload this save to your account?' })
    await prompt.getByRole('button', { name: 'Upload' }).click()
    await expect(page.getByText('“Smoke” is now on your account.')).toBeVisible()
  })

  await test.step('edit it', async () => {
    const stored = page.waitForResponse((r) => r.url().endsWith('/batches') && r.status() === 200)
    await openSaveMenuItem(page, 'Save settings')
    await page.getByRole('textbox', { name: 'Save name' }).fill('Smoke, renamed')
    await page.keyboard.press('Tab')
    await stored
  })

  await test.step('sign out, back to the planner', async () => {
    // The app shows /new at once, before it has left for Kinde's logout. Only the
    // way back loads the page.
    const back = page.waitForRequest(
      (request) => request.isNavigationRequest() && request.url().startsWith(APP),
    )
    await openSaveMenuItem(page, 'Sign out')
    await back
    await expect(page).toHaveURL(`${APP}/new`)
  })

  await test.step('sign back in, and find the edit', async () => {
    await leaveForKinde(page, 'I have an account')
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await button(page, 'Continue').click()
    await finishAtKinde(page, password, nextCode)
    await expect(page.getByRole('banner')).toContainText('Leyton Orient')
    // A full load, so the session also has to come back from Kinde's cookie.
    await page.goto(`${APP}/saves`)
    await expect(button(page, 'Delete Smoke, renamed…')).toBeVisible()
  })

  await test.step('delete the account', async () => {
    await page.goto(`${APP}/account`)
    await expect(page.getByRole('main').getByText(email, { exact: true })).toBeVisible()
    await button(page, 'Delete account…').click()
    const dialog = page.getByRole('alertdialog', { name: 'Delete account?' })
    await dialog.getByRole('checkbox', { name: /^Download a copy/ }).uncheck()
    await dialog.getByRole('textbox', { name: `Type ${email} to confirm` }).fill(email)
    await button(page, 'Delete account').click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Your account and its data have been deleted',
    )
    await button(page, 'Continue without an account').click()
    await expect(page).toHaveURL(`${APP}/new`)
  })
})
