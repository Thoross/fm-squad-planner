// Account mode end to end: the built app with the token seam (ADR 0020 §7),
// served as staging's hostname, against the real API in specs/api-stack.
// `npm run stack` first, then `npm run test:e2e:conformance`.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { openSaveMenuItem, submitNewSave } from '../../testing/save-journey'

const APP = 'https://staging.fmsquad.app'
const API = 'https://api.staging.fmsquad.app'
const STACK = 'http://127.0.0.1:58080'
const HINT = 'fmsp.signed-in'
const TOKEN = 'fmsp-auth-seam'

/** A token for a user of this test's own. */
const newToken = async () => (await fetch(`${STACK}/test-token?sub=${randomUUID()}`)).text()

const opened: Page[] = []

// A request still on its way when a test ends would fail the next one.
test.afterEach(async () => {
  for (const page of opened.splice(0)) {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.context().close()
  }
})

/** A browser on staging's hostname, its storage holding `stored`. */
async function open(browser: Browser, baseURL: string, stored: Record<string, string> = {}) {
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: APP,
          localStorage: Object.entries(stored).map(([name, value]) => ({ name, value })),
        },
      ],
    },
  })
  const page = await context.newPage()
  opened.push(page)
  for (const [from, to] of [
    [APP, baseURL],
    [API, STACK],
  ]) {
    await page.route(`${from}/**`, async (route) => {
      const url = route.request().url().replace(from, to)
      await route.fulfill({ response: await route.fetch({ url }) })
    })
  }
  return page
}

const signedIn = async (browser: Browser, baseURL: string) =>
  open(browser, baseURL, { [HINT]: '1', [TOKEN]: await newToken() })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const row = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: button(page, `Delete ${name}…`) })

/** Setup, from `/new` to the depth chart, under a name of its own. */
async function create(page: Page, name: string) {
  await expect(page).toHaveURL(`${APP}/new`)
  await page.getByLabel('Save name').fill(name)
  await submitNewSave(page, { handBuilt: {} })
  await expect(page).toHaveURL(`${APP}/`)
}

async function toSaves(page: Page) {
  await openSaveMenuItem(page, /^Saves$/)
  await expect(page).toHaveURL(`${APP}/saves`)
}

test('a new account starts at setup, and its save opens on another device', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const page = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await page.goto(APP)
  await create(page, 'First career')

  const other = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await other.goto(APP)
  await expect(other.getByRole('banner')).toContainText('Leyton Orient')
  await toSaves(other)
  await expect(row(other, 'First career')).toContainText('Open now')
  await expect(other.getByText('1 of 3 saves.')).toBeVisible()
})

test('switches, imports a copy, stops at three, and deletes down to setup', async ({
  browser,
  baseURL,
}) => {
  const page = await signedIn(browser, baseURL!)
  await page.goto(APP)
  await create(page, 'First career')
  await toSaves(page)
  await page.getByRole('link', { name: 'New save' }).click()
  await create(page, 'Road to Europe')
  await toSaves(page)
  await expect(row(page, 'Road to Europe')).toContainText('Open now')

  await button(page, 'Open First career').click()
  await expect(page).toHaveURL(`${APP}/`)
  // Marked active, so the next visit starts there.
  await page.reload()
  await toSaves(page)
  await expect(row(page, 'First career')).toContainText('Open now')

  // Exported from the delete dialog, then imported back beside itself.
  await button(page, 'Delete Road to Europe…').click()
  const sent = page.waitForEvent('download')
  await button(page, 'Export it first').click()
  const file = await (await sent).path()
  await expect(page.getByRole('alertdialog')).toContainText('Check it’s in your downloads')
  await button(page, 'Cancel').click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'save.fmsp.json',
    mimeType: 'application/json',
    buffer: await readFile(file),
  })
  await expect(page).toHaveURL(`${APP}/`)
  await toSaves(page)
  await expect(row(page, 'Road to Europe (2)')).toContainText('Open now')
  await expect(page.getByText('3 of 3 saves.')).toBeVisible()
  await expect(button(page, 'New save')).toHaveAttribute('aria-disabled', 'true')
  await expect(button(page, 'Import save…')).toHaveAttribute('aria-disabled', 'true')

  await button(page, 'Delete First career…').click()
  await button(page, 'Delete save').click()
  await expect(page.getByText('2 of 3 saves.')).toBeVisible()
  await button(page, 'Delete Road to Europe (2)…').click()
  await expect(page.getByRole('alertdialog')).toContainText('“Road to Europe” will open next.')
  await button(page, 'Delete save').click()
  await expect(row(page, 'Road to Europe')).toContainText('Open now')
  await expect(page).toHaveURL(`${APP}/saves`)
  await button(page, 'Delete Road to Europe…').click()
  await expect(page.getByRole('alertdialog')).toContainText('You’ll go to setup next.')
  await button(page, 'Delete save').click()
  await expect(page).toHaveURL(`${APP}/new`)
})

test('a save changed on another device is not deleted until it is seen', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const page = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await page.goto(APP)
  await create(page, 'First career')
  await toSaves(page)
  await page.getByRole('link', { name: 'New save' }).click()
  await create(page, 'Road to Europe')
  await toSaves(page)
  await button(page, 'Delete First career…').click()
  await expect(button(page, 'Delete save')).toBeEnabled()

  const other = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await other.goto(`${APP}/saves`)
  await button(other, 'Open First career').click()
  await expect(other).toHaveURL(`${APP}/`)
  await openSaveMenuItem(other, 'Save settings')
  await other.getByRole('textbox', { name: 'Save name' }).fill('Renamed')
  await other.keyboard.press('Tab')
  await toSaves(other)
  await expect(row(other, 'Renamed')).toBeVisible()

  await button(page, 'Delete save').click()
  await expect(page.getByRole('alertdialog')).toContainText('so nothing was deleted')
  await expect(page.getByRole('alertdialog')).toContainText('“Renamed”')
  await button(page, 'Delete save').click()
  await expect(page.getByText('1 of 3 saves.')).toBeVisible()
})

test('signed out, /saves goes to sign-in and back, and Back does not bounce', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const device = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await device.goto(APP)
  await create(device, 'First career')

  const page = await open(browser, baseURL!, { [TOKEN]: token })
  await page.goto(`${APP}/saves`)
  await expect(row(page, 'First career')).toContainText('Open now')
  await expect(page).toHaveURL(`${APP}/saves`)

  // The entry `/saves` had is now where an empty browser starts.
  await page.goBack()
  await expect(page).toHaveURL(`${APP}/new`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up your save')
})

test('a sign-in that fails goes home from /saves, and says so', async ({ browser, baseURL }) => {
  const page = await open(browser, baseURL!)
  await page.goto(`${APP}/saves`)

  await expect(page.getByRole('alert')).toContainText("Sign-in didn't complete.")
  await expect(page).toHaveURL(`${APP}/new`)
})

test('a save only this browser has opens first, until it is deleted', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const device = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await device.goto(APP)
  await create(device, 'In the account')

  const page = await open(browser, baseURL!, { [TOKEN]: token })
  await page.goto(APP)
  await create(page, 'On this laptop')
  await button(page, 'Sign in').click()
  await button(page, 'I have an account').click()
  await expect(page).toHaveURL(`${APP}/`)
  await toSaves(page)

  await expect(row(page, 'On this laptop')).toContainText('Open now')
  await expect(button(page, 'Open In the account')).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText('Upload or delete the save above to open one')).toBeVisible()
  await button(page, 'Delete On this laptop…').click()
  await expect(page.getByRole('alertdialog')).toContainText('deleted from this browser')
  await button(page, 'Delete save').click()

  await expect(row(page, 'In the account')).toContainText('Open now')
  await expect(page.getByText('1 of 3 saves.')).toBeVisible()
})

test('a slow server is owned up to, and an unreachable one offers two ways on', async ({
  browser,
  baseURL,
}) => {
  const page = await signedIn(browser, baseURL!)
  let answer!: () => void
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route(`${API}/v1/saves`, async (route) => {
    await held
    await route.abort()
  })
  await page.goto(APP)
  await expect(page.getByRole('status')).toHaveText('Opening your save…')
  await expect(page.getByRole('status')).toHaveText(
    'Waking up the server — this can take a few seconds',
  )
  answer()

  await expect(page.getByRole('heading', { name: "Can't reach your account" })).toBeVisible({
    timeout: 20_000,
  })
  await button(page, 'Continue without an account').click()
  await expect(page).toHaveURL(`${APP}/new`)
  // The hint is kept, so the next visit asks again.
  expect(await page.evaluate((key) => localStorage.getItem(key), HINT)).toBe('1')

  await page.unroute(`${API}/v1/saves`)
  await button(page, 'Open a save from your account').click()
  await expect(page.getByText('This save is kept in your account.')).toBeVisible()
})

test('an invalid session clears the hint and starts in this browser', async ({
  browser,
  baseURL,
}) => {
  const [head, claims] = (await newToken()).split('.')
  const page = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: `${head}.${claims}.bad` })
  await page.goto(APP)

  await expect(page).toHaveURL(`${APP}/new`)
  await expect(page.getByText('Your save stays in this browser.')).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), HINT)).toBeNull()
})
