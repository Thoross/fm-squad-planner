// `/import` (ADRs 0014, 0016): pick a canonical file, review it, and commit;
// an unreadable file is refused whole, and leaving an uncommitted review asks.
import { page, userEvent } from 'vite-plus/test/browser'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { beforeNavigate, goto } from '$app/navigation'
import { IMPORT_PROMPT } from '#lib/import/prompt.ts'
import { importReview } from '#lib/import/import-review.svelte.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { takeNoticeOnArrival } from '#lib/shell/arrival.ts'
import Page from '../../../../src/routes/(app)/import/+page.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'

type BeforeNavigate = Parameters<Parameters<typeof beforeNavigate>[0]>[0]

vi.mock('$app/navigation', () => ({
  goto: vi.fn(() => Promise.resolve()),
  beforeNavigate: vi.fn(),
}))

const HEADER =
  'name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling'

/** The guard the page registered, called as SvelteKit would for a navigation. */
function navigate(type: BeforeNavigate['type'], to: string | null = 'http://localhost/squad') {
  const cancel = vi.fn()
  const guard = vi.mocked(beforeNavigate).mock.calls.at(-1)![0]
  guard({
    type,
    to: to === null ? null : { url: new URL(to) },
    cancel,
  } as unknown as BeforeNavigate)
  return cancel
}

async function pick(name: string, text: string) {
  await userEvent.upload(page.getByLabelText('Squad file'), new File([text], name))
}

beforeEach(() => {
  vi.mocked(goto).mockClear()
  loaded(undefined, activeSave)
})

describe('the import screen', () => {
  it('names the screen and asks for a CSV or JSON file', async () => {
    await render(Page)

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Import')
    await expect.element(page.getByLabelText('Squad file')).toHaveAttribute('accept', '.csv,.json')
  })

  it('refuses an unreadable file whole, saying why', async () => {
    await render(Page)

    await pick('squad.csv', 'nam,x\n1,2')

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('This file can’t be imported: Line 1: Unknown columns: nam, x.')
  })

  it('names the accepted types for any other file', async () => {
    await render(Page)

    await pick('squad.rtf', 'x')

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'This file can’t be imported: squad.rtf isn’t a file this can read. Pick a .csv or .json file.',
      )
  })

  it('does nothing when the picker is closed with no file', async () => {
    await render(Page)
    const input = page.getByLabelText('Squad file').element() as HTMLInputElement

    input.dispatchEvent(new Event('change', { bubbles: true }))

    await expect.element(page.getByLabelText('Squad file')).toBeVisible()
  })

  it('reviews a readable file, and a commit lands on the squad with the notice', async () => {
    const importBatch = vi
      .spyOn(activeSave, 'importBatch')
      .mockResolvedValue({ outcome: 'applied' })
    await render(Page)

    await pick('squad.csv', `${HEADER}\nNew Boy,DC,3,first_team,3,4\n`)
    await expect.element(page.getByRole('listbox', { name: 'Rows in the file' })).toBeVisible()
    await page.getByRole('button', { name: 'Import' }).click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/squad'))
    expect(importBatch).toHaveBeenCalledOnce()
    expect(takeNoticeOnArrival()).toBe('0 updated, 1 added, 0 unchanged, 0 not imported')
    // Leaving after the commit asks nothing.
    expect(navigate('goto')).not.toHaveBeenCalled()
  })
})

describe('the three steps (Figma 39-2, 75-2)', () => {
  it('says nothing changes until the review, then numbers the steps', async () => {
    await render(Page)

    await expect
      .element(page.getByText(/^\s*Bring your squad over from FM, or update it\./))
      .toHaveTextContent(
        'Bring your squad over from FM, or update it. Nothing changes until you’ve reviewed every row and pressed Import.',
      )
    expect(
      page
        .getByRole('heading', { level: 2 })
        .elements()
        .map((h) => h.textContent!.replace(/\s+/g, ' ').trim()),
    ).toEqual(['1 Copy the prompt', '2 Give it your screenshots', '3 Bring back its answer'])
    await expect
      .element(page.getByRole('listitem').filter({ hasText: 'Registration' }))
      .toHaveTextContent('Registration, optional, for who counts as foreign.')
    await expect.element(page.getByText('or', { exact: true })).toBeVisible()
    await expect
      .element(page.getByText(/^\s*Making the file yourself\?/))
      .toHaveTextContent(
        'Making the file yourself? The file format lists every column and the values each one takes.',
      )
  })

  it('puts the steps side by side on a desktop and stacks them on a phone', async () => {
    await page.viewport(1440, 900)
    await render(Page)
    const tops = () =>
      page
        .getByRole('heading', { level: 2 })
        .elements()
        .map((h) => Math.round(h.getBoundingClientRect().top))

    expect(new Set(tops()).size).toBe(1)

    await page.viewport(390, 844)
    await vi.waitFor(() => expect(tops()).toEqual([...tops()].sort((a, b) => a - b)))
    expect(new Set(tops()).size).toBe(3)
  })
})

describe('the AI prompt (ADR 0022 §2)', () => {
  it('copies the fixed prompt to the clipboard, and says so', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await render(Page)

    await page.getByRole('button', { name: 'Copy prompt' }).click()

    expect(writeText).toHaveBeenCalledExactlyOnceWith(IMPORT_PROMPT)
    await expect.element(page.getByRole('status')).toHaveTextContent('Prompt copied.')
  })

  it('says when the browser refuses the copy', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    await render(Page)

    await page.getByRole('button', { name: 'Copy prompt' }).click()

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('Couldn’t copy the prompt. Your browser blocked the clipboard.')
  })
})

describe('pasting an AI’s answer (ADR 0022 §4)', () => {
  const ANSWER = JSON.stringify([
    {
      name: 'New Boy',
      positions: ['DC'],
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
    },
  ])

  it('can’t be reviewed until something is pasted', async () => {
    await render(Page)

    await expect.element(page.getByRole('button', { name: 'Review pasted JSON' })).toBeDisabled()
    await page.getByLabelText('The AI’s answer').fill('   ')
    await expect.element(page.getByRole('button', { name: 'Review pasted JSON' })).toBeDisabled()
  })

  it('reviews pasted JSON, with its wrapping code fence stripped', async () => {
    await render(Page)

    await page.getByLabelText('The AI’s answer').fill('```json\n' + ANSWER + '\n```')
    await page.getByRole('button', { name: 'Review pasted JSON' }).click()

    await expect.element(page.getByRole('listbox', { name: 'Rows in the file' })).toBeVisible()
    await expect.element(page.getByRole('option', { name: /New Boy/ })).toBeVisible()
  })

  it('refuses unreadable pasted text in one sentence, with the line and what to do', async () => {
    await render(Page)

    await page.getByLabelText('The AI’s answer').fill('```json\n[\n  {\n    "name": "Luke Ma')
    await page.getByRole('button', { name: 'Review pasted JSON' }).click()

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'The pasted text can’t be imported. Line 4: the JSON ends early, so the AI’s answer was probably cut off. Ask it to finish, then paste the whole answer.',
      )
    await expect
      .element(page.getByLabelText('The AI’s answer'))
      .toHaveAttribute('aria-invalid', 'true')
  })

  it('gives the decoder’s reason when the pasted text is JSON but not a list', async () => {
    await render(Page)

    await page.getByLabelText('The AI’s answer').fill('{"name": "New Boy"}')
    await page.getByRole('button', { name: 'Review pasted JSON' }).click()

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'The pasted text can’t be imported. A JSON import is a list of players: [ {…}, {…} ].',
      )
  })
})

describe('leaving with a review', () => {
  async function reviewing() {
    await render(Page)
    await pick('squad.csv', `${HEADER}\nNew Boy,DC,3,first_team,3,4\n`)
    await expect.element(page.getByRole('listbox')).toBeVisible()
  }

  it('goes back to pick or paste a file on Start again, and then lets you go', async () => {
    await reviewing()

    await page.getByRole('button', { name: 'Start again…' }).click()
    await page.getByRole('button', { name: 'Start again', exact: true }).click()

    await expect.element(page.getByLabelText('Squad file')).toBeVisible()
    expect(navigate('link')).not.toHaveBeenCalled()
  })

  it('lets you go when there is no review', async () => {
    await render(Page)

    expect(navigate('link')).not.toHaveBeenCalled()
  })

  it('asks first, and Keep reviewing stays', async () => {
    await reviewing()

    expect(navigate('link')).toHaveBeenCalledOnce()
    await expect
      .element(page.getByRole('alertdialog', { name: 'Discard this import?' }))
      .toBeVisible()
    await page.getByRole('button', { name: 'Keep reviewing' }).click()

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(goto).not.toHaveBeenCalled()
    await expect.element(page.getByRole('listbox')).toBeVisible()
  })

  it('goes where it was headed once you discard', async () => {
    await reviewing()

    navigate('link', 'http://localhost/budget')
    await page.getByRole('button', { name: 'Discard' }).click()

    expect(goto).toHaveBeenCalledWith(new URL('http://localhost/budget'))
    expect(navigate('goto')).not.toHaveBeenCalled()
  })

  it('goes on with what the discard held up, unless you keep reviewing first', async () => {
    await reviewing()
    const signOut = vi.fn()
    navigate('goto')
    importReview.onDiscard = signOut
    await page.getByRole('button', { name: 'Keep reviewing' }).click()
    navigate('link')
    expect(importReview.onDiscard).toBeNull()

    importReview.onDiscard = signOut
    await page.getByRole('button', { name: 'Discard' }).click()

    expect(signOut).toHaveBeenCalledOnce()
    expect(goto).not.toHaveBeenCalled()
  })

  it('is known to the shell, which can let the visitor go without asking', async () => {
    await render(Page)
    expect(importReview.guarded).toBe(false)
    await reviewing()
    expect(importReview.guarded).toBe(true)

    importReview.guarded = false

    expect(navigate('goto')).not.toHaveBeenCalled()
  })

  it('leaves closing the tab to the browser’s own prompt', async () => {
    await reviewing()

    expect(navigate('leave', null)).toHaveBeenCalledOnce()
    expect(navigate('link', null)).toHaveBeenCalledOnce()

    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })
})
