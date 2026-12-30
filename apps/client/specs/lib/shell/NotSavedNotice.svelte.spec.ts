import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import NotSavedNotice from '#lib/shell/NotSavedNotice.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'

describe('the not-saved notice', () => {
  it('shows nothing while every change is saved', async () => {
    await render(NotSavedNotice, { save: loaded() })

    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it.each([
    ['conflict', 'the save was changed somewhere else, such as another tab'],
    ['invalid', "it didn't pass the save's checks"],
    ['full', "this browser's storage is full"],
  ] as const)('explains %s until dismissed', async (reason, words) => {
    const save = loaded()
    save.notSaved = reason
    await render(NotSavedNotice, { save })

    const alert = page.getByRole('alert')
    await expect.element(alert).toBeVisible()
    expect(alert.element().textContent).toContain(
      `Your last change wasn't saved: ${words}. The save has been reloaded.`,
    )

    await page.getByRole('button', { name: 'Dismiss' }).click()
    await expect.element(alert).not.toBeInTheDocument()
  })

  it.each([
    ['conflict', 'the save was changed somewhere else, such as another tab'],
    ['invalid', "they didn't pass the save's checks"],
    ['full', 'your account has reached 10 MiB, the most it can hold'],
  ] as const)('speaks of changes when kept ones are lost to %s', async (reason, words) => {
    const save = loaded()
    save.mode = 'account'
    save.notSaved = reason
    save.notSavedKept = true
    await render(NotSavedNotice, { save })

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(`Your last changes weren't saved: ${words}. The save has been reloaded.`)
  })

  it('says an account is full, not this browser', async () => {
    const save = loaded()
    save.mode = 'account'
    save.notSaved = 'full'
    await render(NotSavedNotice, { save })

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('your account has reached 10 MiB, the most it can hold')
  })
})
