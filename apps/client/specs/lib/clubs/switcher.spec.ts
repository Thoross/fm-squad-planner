import { describe, expect, it } from 'vite-plus/test'
import { clubsInOrder, switchClub } from '#lib/clubs/switcher.ts'
import { applyEdits, checkEdits } from '#lib/save/write-queue.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'
import { withClub } from '#specs/fixtures/withClub.ts'

describe('clubsInOrder', () => {
  it('lists clubs still in post first, then by tenure start, newest first', () => {
    const save = storedSave()
    save.clubs[0].tenure_end = '2027-05-01'
    withClub(save, 'Oldest', { start: '2018-07-01', end: '2020-05-01' })
    withClub(save, 'Current', { start: '2027-06-01' })
    withClub(save, 'Middle', { start: '2021-07-01', end: '2026-05-01' })

    expect(clubsInOrder(save).map((c) => c.name)).toEqual([
      'Current',
      'Test United',
      'Middle',
      'Oldest',
    ])
  })
})

describe('switchClub', () => {
  it('points the save at the club', () => {
    const save = storedSave(newSave())
    const other = withClub(save, 'Old Rovers', { start: '2020-07-01', end: '2021-05-01' })
    const edits = switchClub(save, other)
    expect(checkEdits(save, edits)).toEqual([])

    expect(applyEdits(save, edits).save.active_club_id).toBe(other)
  })
})
