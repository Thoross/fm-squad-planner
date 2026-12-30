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
    if (!page.isClosed()) {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
    }
    await page.context().unrouteAll({ behavior: 'ignoreErrors' })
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
    await context.route(`${from}/**`, async (route) => {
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

/** A browser whose own save was there before `token`'s user signed in, so the prompt opens. */
const signInOver = async (browser: Browser, baseURL: string, token: string, name: string) => {
  const page = await open(browser, baseURL, { [TOKEN]: token })
  await page.goto(APP)
  await create(page, name)
  await button(page, 'Sign in').click()
  await button(page, 'I have an account').click()
  await expect(page).toHaveURL(`${APP}/`)
  await expect(prompt(page)).toContainText(name)
  return page
}

const prompt = (page: Page) =>
  page.getByRole('alertdialog', { name: 'Upload this save to your account?' })
/** Whether *Keep in this browser* is stored. The prompt closes first, and a reload before then asks again. */
const declineStored = async (page: Page) =>
  JSON.stringify(await page.context().storageState({ indexedDB: true })).includes(
    'upload-declined:',
  )
const onlyHere = (page: Page) => page.getByRole('region', { name: 'Only in this browser' })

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

  const page = await signInOver(browser, baseURL!, token, 'On this laptop')
  await button(page, 'Keep in this browser').click()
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

test('uploads the browser’s save on sign-in, beside one of the same name', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const device = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await device.goto(APP)
  await create(device, 'First career')

  const page = await signInOver(browser, baseURL!, token, 'First career')
  await expect(prompt(page)).toContainText('Leyton Orient')
  // The bar behind the prompt has an Upload too.
  await prompt(page).getByRole('button', { name: 'Upload' }).click()

  await expect(page.getByText('“First career (2)” is now on your account.')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(onlyHere(page)).toBeHidden()
  await expect(page.getByRole('main')).toBeFocused()

  await page.reload()
  await expect(page.getByRole('banner')).toContainText('Leyton Orient')
  await toSaves(page)
  await expect(row(page, 'First career (2)')).toContainText('Open now')
  await expect(page.getByText('2 of 3 saves.')).toBeVisible()
  await expect(page.getByText('Only in this browser')).toBeHidden()
})

test('an upload whose tab closed before the answer finishes at the next visit', async ({
  browser,
  baseURL,
}) => {
  const page = await signInOver(browser, baseURL!, await newToken(), 'First career')
  // The account takes the save, and this tab never hears.
  const landed = new Promise<number>((resolve) => {
    void page.route(`${API}/v1/saves`, async (route) => {
      if (route.request().method() !== 'POST') {
        return route.fallback()
      }
      resolve((await route.fetch({ url: `${STACK}/v1/saves` })).status())
    })
  })
  await prompt(page).getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Uploading “First career”…')
  expect(await landed).toBe(201)

  const next = await page.context().newPage()
  await page.close()
  await next.goto(APP)
  await expect(next.getByText('“First career” is now on your account.')).toBeVisible()
  await toSaves(next)
  await expect(row(next, 'First career')).toContainText('Open now')
  await expect(next.getByText('1 of 3 saves.')).toBeVisible()
  await expect(next.getByText('Only in this browser')).toBeHidden()
})

test('a save kept in this browser is not asked about again, and /saves still uploads it', async ({
  browser,
  baseURL,
}) => {
  const page = await signInOver(browser, baseURL!, await newToken(), 'First career')
  await button(page, 'Keep in this browser').click()
  await expect(prompt(page)).toBeHidden()
  await expect(onlyHere(page)).toBeVisible()
  await expect.poll(() => declineStored(page)).toBe(true)

  await page.reload()
  await expect(onlyHere(page)).toBeVisible()
  await expect(prompt(page)).toBeHidden()

  await toSaves(page)
  await expect(page.getByText('0 of 3 saves in your account.')).toBeVisible()
  await button(page, 'Upload First career').click()
  await prompt(page).getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByText('“First career” is now on your account.')).toBeVisible()
  await expect(row(page, 'First career')).toContainText('Open now')
  await expect(page.getByText('1 of 3 saves.')).toBeVisible()
  await expect(page.getByText('Only in this browser')).toBeHidden()
  // The button that opened the prompt went with its row.
  await expect(page.getByRole('main')).toBeFocused()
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

const hint = (page: Page) => page.evaluate((key) => localStorage.getItem(key), HINT)

/** Refuse every change the open save sends, as `status`. */
const refuseChanges = (page: Page, status: number) =>
  page.route(`${API}/v1/saves/*/batches`, (route) => route.fulfill({ status, body: '{}' }))

const rename = async (page: Page, name: string) => {
  await openSaveMenuItem(page, 'Save settings')
  await page.getByRole('textbox', { name: 'Save name' }).fill(name)
  await page.keyboard.press('Tab')
}

test('signing out stores the last change, then starts in this browser', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const page = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await page.goto(APP)
  await create(page, 'First career')
  await rename(page, 'Renamed')
  await toSaves(page)
  await openSaveMenuItem(page, 'Sign out')

  await expect(page).toHaveURL(`${APP}/new`)
  await expect(page.getByText('Your save stays in this browser.')).toBeVisible()
  expect(await hint(page)).toBeNull()

  const other = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await other.goto(`${APP}/saves`)
  await expect(row(other, 'Renamed')).toContainText('Open now')
})

test('signing out asks first when a change can’t be stored', async ({ browser, baseURL }) => {
  test.slow()
  const page = await signedIn(browser, baseURL!)
  await page.goto(APP)
  await create(page, 'First career')
  await refuseChanges(page, 503)
  await rename(page, 'Renamed')
  await openSaveMenuItem(page, 'Sign out')

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Saving your changes…')
  await expect(dialog).toContainText('1 change hasn’t reached your account', { timeout: 30_000 })
  await expect(button(page, 'Stay signed in')).toBeFocused()
  await button(page, 'Stay signed in').click()
  await expect(dialog).toBeHidden()
  expect(await hint(page)).toBe('1')

  await openSaveMenuItem(page, 'Sign out')
  await button(page, 'Sign out anyway').click({ timeout: 30_000 })
  await expect(page).toHaveURL(`${APP}/new`)
  expect(await hint(page)).toBeNull()
})

test('a session that ends over an account save says so, and can go on without it', async ({
  browser,
  baseURL,
}) => {
  const page = await signedIn(browser, baseURL!)
  await page.goto(APP)
  await create(page, 'First career')
  await refuseChanges(page, 401)
  await rename(page, 'Renamed')

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('You’ve been signed out')
  expect(await hint(page)).toBeNull()
  await button(page, 'Continue without an account').click()
  await expect(dialog).toContainText('1 change hasn’t reached your account and will be lost.')
  await button(page, 'Continue anyway').click()

  await expect(page).toHaveURL(`${APP}/new`)
  await expect(dialog).toBeHidden()
})

test('changes unsent when a session ends are saved once the user is back', async ({
  browser,
  baseURL,
}) => {
  const token = await newToken()
  const page = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await page.goto(APP)
  await create(page, 'First career')
  await refuseChanges(page, 401)
  await rename(page, 'Renamed')
  await expect(page.getByRole('alertdialog')).toContainText(
    'Your last few changes are kept and will be saved when you’re back.',
  )

  await page.unroute(`${API}/v1/saves/*/batches`)
  const stored = page.waitForResponse((r) => r.url().endsWith('/batches') && r.status() === 200)
  await button(page, 'Sign in again').click()
  await stored
  await expect(page.getByRole('alertdialog')).toBeHidden()

  const other = await open(browser, baseURL!, { [HINT]: '1', [TOKEN]: token })
  await other.goto(`${APP}/saves`)
  await expect(row(other, 'Renamed')).toContainText('Open now')
  await page.reload()
  await toSaves(page)
  await expect(row(page, 'Renamed')).toContainText('Open now')
  await expect(page.getByRole('alert')).toBeHidden()
})
