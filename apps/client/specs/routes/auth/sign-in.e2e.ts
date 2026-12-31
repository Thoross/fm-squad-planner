// The sign-in round trip on the built app, served as staging's hostname, with
// Kinde and the API faked at the network. The SDK is the real one, in the
// cookie mode localhost can't reach, so this pins what the adapter reads of it.
import { expect, test, type Page } from '@playwright/test'
import { submitNewSave } from '../testing/save-journey'
import { jwt } from '../../lib/auth/testing/jwt'

const APP = 'https://staging.fmsquad.app'
const AUTH = 'https://auth.staging.fmsquad.app'
const cors = {
  'access-control-allow-origin': APP,
  'access-control-allow-credentials': 'true',
}

/** What Kinde answers on its sign-in page: a code, or an error. */
type Answer = Record<string, string>

async function staging(page: Page, baseURL: string, answer: Answer) {
  const seen = { wakes: [] as Record<string, string>[], grants: [] as string[] }
  await page.route(`${APP}/**`, async (route) => {
    const url = route.request().url().replace(APP, baseURL)
    await route.fulfill({ response: await route.fetch({ url }) })
  })
  await page.route('https://api.staging.fmsquad.app/v1/wake', async (route) => {
    seen.wakes.push(route.request().headers())
    await route.fulfill({ status: 204, headers: cors })
  })
  // The upload prompt asks as it opens. Unfaked, the real API's 401 would end the session.
  await page.route('https://api.staging.fmsquad.app/v1/capacity-check', (route) =>
    route.fulfill({
      status: 204,
      headers: { ...cors, 'access-control-allow-headers': '*, authorization, content-type' },
    }),
  )
  await page.route(`${AUTH}/oauth2/auth?*`, async (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('redirect_uri')!)
    back.search = String(new URLSearchParams({ state: asked.get('state')!, ...answer }))
    await route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back.href)})</script>`,
    })
  })
  await page.route(`${AUTH}/oauth2/token`, async (route) => {
    seen.grants.push(new URLSearchParams(route.request().postData()!).get('grant_type')!)
    await route.fulfill({
      headers: cors,
      json: {
        access_token: jwt({ sub: 'kp_sam' }),
        id_token: jwt({ sub: 'kp_sam', email: 'sam@example.com' }),
        refresh_token: 'refresh',
        expires_in: 900,
      },
    })
  })
  return seen
}

const account = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const accountLink = (page: Page, name: string) => page.getByRole('link', { name, exact: true })

// A font still on its way when a test ends would fail the next one.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }))

/** A local save on staging's origin, then away to Kinde from the squad screen. */
async function signInFromSquad(page: Page) {
  await page.goto(APP)
  await submitNewSave(page)
  await expect(page).toHaveURL(`${APP}/import`)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(page).toHaveURL(`${APP}/squad`)
  await account(page, 'Sign in').click()
  await account(page, 'I have an account').click()
}

test('signing in comes back to the same screen, and a reload stays signed in', async ({
  page,
  baseURL,
}) => {
  const seen = await staging(page, baseURL!, { code: 'the-code' })
  await signInFromSquad(page)

  await account(page, 'Keep in this browser').click()
  await expect(accountLink(page, 'Account: sam@example.com')).toHaveText('S')
  await expect(page).toHaveURL(`${APP}/squad`)
  await expect(page.getByRole('banner')).toContainText('Leyton Orient')
  expect(seen.grants).toEqual(['authorization_code'])
  // Once, on leaving: the callback fires none.
  expect(seen.wakes).toHaveLength(1)

  await page.reload()

  await expect(accountLink(page, 'Account: sam@example.com')).toBeVisible()
  expect(seen.grants).toEqual(['authorization_code', 'refresh_token'])
  expect(seen.wakes).toHaveLength(2)
  expect(seen.wakes.filter((headers) => 'authorization' in headers)).toEqual([])
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  expect(stored).toContain('"fmsp.signed-in":"1"')
  expect(stored).not.toContain(jwt({ sub: 'kp_sam' }).split('.')[0])
})

test('a cancelled sign-in comes back signed out, and says so', async ({ page, baseURL }) => {
  await staging(page, baseURL!, { error: 'access_denied' })
  await signInFromSquad(page)

  await expect(page.getByRole('alert')).toContainText("Sign-in didn't complete.")
  await expect(page).toHaveURL(`${APP}/squad`)
  await expect(account(page, 'Sign in')).toBeVisible()
})

test('a host with no accounts says so', async ({ page }) => {
  await page.goto('/')
  await submitNewSave(page)

  await expect(account(page, "Accounts aren't available on this site")).toBeVisible()
})

// With no local save, the page the user comes back to waits on the account's saves.
// `then` heads the page that loads: with no saves, `/saves` and `/` go on to setup.
for (const { path, title, then } of [
  { path: '/account', title: 'Account · FM Squad Planner', then: 'Account' },
  { path: '/saves', title: 'Saves · FM Squad Planner', then: 'Set up your save' },
  { path: '/', title: 'Depth chart · FM Squad Planner', then: 'Set up your save' },
]) {
  test(`coming back to ${path} announces it while its placeholder shows`, async ({
    page,
    baseURL,
  }) => {
    await staging(page, baseURL!, { code: 'the-code' })
    const { promise: held, resolve: release } = Promise.withResolvers<void>()
    await page.route('https://api.staging.fmsquad.app/v1/saves', async (route) => {
      if (route.request().method() === 'GET') {
        await held
      }
      await route.fulfill({
        headers: { ...cors, 'access-control-allow-headers': 'authorization, content-type' },
        json: [],
      })
    })
    const asked = page.waitForRequest('https://api.staging.fmsquad.app/v1/saves')

    await page.goto(`${APP}${path}`)
    if (path === '/') {
      await account(page, 'Sign in to open a save from your account').click()
    }
    await asked

    await expect(page).toHaveURL(`${APP}${path}`)
    await expect(page.locator('#svelte-announcer')).toHaveText(title)
    await expect(page).toHaveTitle(title)
    const heading = page.getByRole('heading', { level: 1, name: then, exact: true })
    await expect(heading).toBeHidden()

    release()
    await expect(heading).toBeVisible()
    await expect(page).toHaveTitle(`${then} · FM Squad Planner`)
    await expect(page.locator('#svelte-announcer')).toHaveText(`${then} · FM Squad Planner`)
  })
}
