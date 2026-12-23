// Where the shell header's save actions sit, with the app's CSS loaded, at
// Figma's two frame widths (FA07). Apart from AppHeader.svelte.spec.ts, whose
// take-over dialog test doesn't close under the app's CSS.
import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import AppHeader from '#lib/shell/AppHeader.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { withClub } from '#specs/fixtures/withClub.ts'
import { expectMenuFitsPhone } from '#specs/utils/menu.ts'

const box = (el: Element) => el.getBoundingClientRect()
const button = (name: string | RegExp) => box(page.getByRole('button', { name }).element())
const inOrder = (boxes: DOMRect[]) => boxes.every((r, i) => i === 0 || r.left >= boxes[i - 1].right)

async function header(width: number, saving: 'idle' | 'held' = 'idle', journeyman = false) {
  await page.viewport(width, 900)
  const bundle = newSave()
  if (journeyman) {
    bundle.save.save_type = 'journeyman'
  }
  const save = loaded(bundle)
  if (saving === 'held') {
    save.saving = 'held'
  }
  await render(AppHeader, { save, pathname: '/' })
  return {
    advance: button('Advance Season'),
    theme: button(/^Theme:/),
    menu: button('Save menu'),
    account: button('Sign in'),
    nav: box(page.getByRole('navigation', { name: 'Screens' }).element()),
    club: box(page.getByText('Test United', { exact: true }).element()),
  }
}

afterEach(() => page.viewport(1280, 720))

describe('the shell header’s save actions', () => {
  it('sit at the right of the one row at 1440px: Not saved yet · Retry, Advance Season, theme, Save menu, account', async () => {
    const at = await header(1440, 'held')
    const status = box(page.getByRole('status').element())

    expect(inOrder([at.nav, status, at.advance, at.theme, at.menu, at.account])).toBe(true)
    for (const r of [status, at.advance, at.theme, at.menu, at.account]) {
      expect(r.top).toBeLessThan(at.nav.bottom)
    }
    expect(Math.round(at.account.right)).toBe(1440 - 16)
  })

  it('still fit the one row at 1440px beside a journeyman’s Clubs…', async () => {
    const at = await header(1440, 'held', true)
    const clubs = button('Clubs…')
    const status = box(page.getByRole('status').element())

    expect(
      inOrder([at.club, clubs, at.nav, status, at.advance, at.theme, at.menu, at.account]),
    ).toBe(true)
    for (const r of [clubs, status, at.menu, at.account]) {
      expect(r.top).toBeLessThan(at.nav.bottom)
    }
  })

  it('take a row of their own at 390px, between the club and the nav, at its right', async () => {
    const at = await header(390)

    expect(inOrder([at.advance, at.theme, at.menu, at.account])).toBe(true)
    expect(at.advance.top).toBeGreaterThan(at.club.bottom)
    expect(at.nav.top).toBeGreaterThan(at.account.bottom)
    expect(Math.round(at.account.right)).toBe(390 - 16)
  })

  it('wrap Not saved yet · Retry onto that row at 390px, never scrolling the page sideways', async () => {
    const at = await header(390, 'held')
    const status = box(page.getByRole('status').element())

    expect(status.top).toBeGreaterThan(at.club.bottom)
    expect(at.nav.top).toBeGreaterThan(Math.max(status.bottom, at.menu.bottom))
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})

describe('the shell header’s menus on a 320px screen', () => {
  it('fit the save menu', async () => {
    await header(320)
    await page.getByRole('button', { name: 'Save menu' }).click()

    expectMenuFitsPhone()
  })

  it('scroll a journeyman’s clubs when they are taller than the screen', async () => {
    await page.viewport(320, 480)
    const bundle = newSave()
    bundle.save.save_type = 'journeyman'
    for (let i = 1; i <= 12; i++) {
      withClub(bundle, `Borussia Mönchengladbach ${i}`, { start: '2020-07-01', end: '2021-06-30' })
    }
    await render(AppHeader, { save: loaded(bundle), pathname: '/' })
    await page.getByRole('button', { name: 'Clubs…' }).click()

    const menu = expectMenuFitsPhone()
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight)
    menu.scrollTop = menu.scrollHeight
    const last = page.getByRole('menuitem', { name: 'Take over a new club…' }).element()
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      menu.getBoundingClientRect().bottom,
    )
  })
})
