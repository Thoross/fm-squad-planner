// `/import` (ADRs 0014, 0016): pick a canonical file, review it, and commit;
// an unreadable file is refused whole, and leaving an uncommitted review asks.
import { page, userEvent } from 'vitest/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { beforeNavigate, goto } from '$app/navigation'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { takeNoticeOnArrival } from '#lib/shell/arrival.ts'
import Page from '../../../../src/routes/(app)/import/+page.svelte'

type BeforeNavigate = Parameters<Parameters<typeof beforeNavigate>[0]>[0]
import { loaded } from '../../../lib/shell/testing/loaded'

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
    render(Page)

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Import')
    await expect.element(page.getByLabelText('Squad file')).toHaveAttribute('accept', '.csv,.json')
  })

  it('refuses an unreadable file whole, saying why', async () => {
    render(Page)

    await pick('squad.csv', 'nam,x\n1,2')

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('This file can’t be imported: Line 1: Unknown columns: nam, x.')
  })

  it('names the accepted types for any other file', async () => {
    render(Page)

    await pick('squad.rtf', 'x')

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'This file can’t be imported: squad.rtf isn’t a file this can read. Pick a .csv or .json file.',
      )
  })

  it('does nothing when the picker is closed with no file', async () => {
    render(Page)
    const input = page.getByLabelText('Squad file').element() as HTMLInputElement

    input.dispatchEvent(new Event('change', { bubbles: true }))

    await expect.element(page.getByLabelText('Squad file')).toBeVisible()
  })

  it('reviews a readable file, and a commit lands on the squad with the notice', async () => {
    const importBatch = vi
      .spyOn(activeSave, 'importBatch')
      .mockResolvedValue({ outcome: 'applied' })
    render(Page)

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

describe('leaving with a review', () => {
  async function reviewing() {
    render(Page)
    await pick('squad.csv', `${HEADER}\nNew Boy,DC,3,first_team,3,4\n`)
    await expect.element(page.getByRole('listbox')).toBeVisible()
  }

  it('lets you go when there is no review', async () => {
    render(Page)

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

  it('leaves closing the tab to the browser’s own prompt', async () => {
    await reviewing()

    expect(navigate('leave', null)).toHaveBeenCalledOnce()
    expect(navigate('link', null)).toHaveBeenCalledOnce()

    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })
})
