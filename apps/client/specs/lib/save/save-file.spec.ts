// JSON save export and import as plain functions (ADR 0017): the envelope,
// the file name, and the import's order — parse, check, migrate, fresh ids,
// validate — with an invalid file refused whole.
import { formatRejection, validateSave, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import {
  SAVE_FILE_FORMAT,
  exportSave,
  readSaveFile,
  refusalMessages,
  saveFileName,
} from '#lib/save/save-file.ts'
import { CURRENT_SCHEMA_VERSION, type MigrationChain } from '#lib/storage/local/migrations.ts'
import { fullSave } from '../storage/testing/fixtures'
import schemaV1 from '../storage/local/fixtures/schema-v1.json'
import schemaV2 from '../storage/local/fixtures/schema-v2.json'
import { newSave } from '#specs/fixtures/newSave.ts'

const NOW = new Date(2026, 10, 18, 16, 30)

/** `save` as the store holds it: every row versioned and timestamped. */
function stored(save: SaveBundle): SaveBundle {
  const stamp = {
    version: 3,
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-02T10:00:00Z',
  }
  return {
    ...save,
    save: { ...save.save, ...stamp },
    clubs: save.clubs.map((row) => ({ ...row, ...stamp })),
    seasons: save.seasons.map((row) => ({ ...row, ...stamp })),
    players: save.players.map((row) => ({ ...row, ...stamp })),
    formations: save.formations.map((row) => ({ ...row, ...stamp })),
    formation_positions: save.formation_positions.map((row) => ({ ...row, ...stamp })),
    depth_slots: save.depth_slots.map((row) => ({ ...row, ...stamp })),
    transfer_plans: save.transfer_plans.map((row) => ({ ...row, ...stamp })),
    transfer_plan_sales: save.transfer_plan_sales.map((row) => ({ ...row, ...stamp })),
    transfer_plan_targets: save.transfer_plan_targets.map((row) => ({ ...row, ...stamp })),
  }
}

const envelope = (save: unknown, schema_version: unknown = CURRENT_SCHEMA_VERSION) =>
  JSON.stringify({ format: SAVE_FILE_FORMAT, schema_version, exported_at: NOW, save })

describe('exportSave', () => {
  it('writes the envelope on the local schema version, stamped with the time', () => {
    const file = exportSave(newSave(), NOW)

    expect(JSON.parse(file.contents)).toMatchObject({
      format: 'fmsp-save',
      schema_version: CURRENT_SCHEMA_VERSION,
      exported_at: NOW.toISOString(),
    })
  })

  it('strips every version and timestamp, and keeps every id and pointer', () => {
    const save = fullSave()

    const file = exportSave(stored(save), NOW)

    expect(JSON.parse(file.contents).save).toEqual(save)
    expect(file.contents).not.toMatch(/"(version|created_at|updated_at)"/)
  })

  it('names the file for the save, the game and the day', () => {
    const save = newSave()
    save.save.name = 'Road to Europe'
    expect(exportSave(save, NOW).name).toBe('Road to Europe — FM26 — 2026-11-18.fmsp.json')
  })
})

describe('saveFileName', () => {
  it('removes characters unsafe in file names', () => {
    const { save } = newSave()

    const name = saveFileName({ ...save, name: 'A/B\\C:D*E?F"G<H>I|J\u0007K' }, NOW)

    expect(name).toBe('ABCDEFGHIJK — FM26 — 2026-11-18.fmsp.json')
  })

  it('pads the month and day', () => {
    expect(saveFileName(newSave().save, new Date(2027, 0, 5))).toMatch(/— 2027-01-05\.fmsp\.json$/)
  })
})

describe('readSaveFile', () => {
  it('reads back an export as a valid save with every id fresh', () => {
    const save = fullSave()

    const read = readSaveFile(exportSave(stored(save), NOW).contents)

    expect(read.ok).toBe(true)
    const bundle = (read as { bundle: SaveBundle }).bundle
    expect(validateSave(bundle).ok).toBe(true)
    expect(bundle.save.id).not.toBe(save.save.id)
    expect(bundle.save.manager_name).toBe(save.save.manager_name)
    expect(bundle.players.map((p) => p.name)).toEqual(save.players.map((p) => p.name))
    expect(bundle.players.map((p) => p.id)).not.toContain(save.players[0].id)
  })

  it('takes the ids it mints from the caller', () => {
    let next = 0
    const mint = () => `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`

    const read = readSaveFile(envelope(newSave()), { mint })

    expect(read).toMatchObject({
      ok: true,
      bundle: { save: { id: '00000000-0000-4000-8000-000000000000' } },
    })
  })

  it.each([
    ['text that is not JSON', 'not json {'],
    ['JSON that is not an object', '[1, 2]'],
    ['a missing format', JSON.stringify({ schema_version: 1, save: newSave() })],
    ['another format', JSON.stringify({ format: 'fm-squad', schema_version: 1, save: newSave() })],
    ['a missing schema version', JSON.stringify({ format: SAVE_FILE_FORMAT, save: newSave() })],
    ['a schema version that is not a whole number', envelope(newSave(), 1.5)],
    ['a schema version below 1', envelope(newSave(), 0)],
    ['a save that is not an object', envelope('a save')],
  ])('refuses %s as not a save', (_, text) => {
    expect(readSaveFile(text)).toEqual({ ok: false, reason: 'not_a_save' })
  })

  it('refuses a file newer than the code, without reading the save', () => {
    expect(readSaveFile(envelope('anything', CURRENT_SCHEMA_VERSION + 1))).toEqual({
      ok: false,
      reason: 'newer',
    })
  })

  it('migrates an older file through the local chain before checking it', () => {
    const chain: MigrationChain = {
      current: 2,
      steps: {
        1: (doc) => {
          const stored = doc as { document: SaveBundle }
          const save = { ...stored.document.save, manager_name: 'Migrated' }
          return { ...stored, schema_version: 2, document: { ...stored.document, save } }
        },
      },
    }

    const read = readSaveFile(envelope(newSave(), 1), { chain })

    expect(read).toMatchObject({ ok: true, bundle: { save: { manager_name: 'Migrated' } } })
  })

  it.each([
    [1, schemaV1],
    [2, schemaV2],
  ])('names a save from a version %s file after its manager (ADR 0031 §3)', (version, frozen) => {
    const read = readSaveFile(envelope(frozen.document, version))

    expect(read).toMatchObject({
      ok: true,
      bundle: { save: { name: 'Frozen Fixture', manager_name: 'Frozen Fixture' } },
    })
  })

  it('refuses an invalid save whole, naming rows by their fresh ids', () => {
    const save = newSave()
    save.players[0].name = ''

    const read = readSaveFile(envelope(save))

    expect(read.ok).toBe(false)
    const { reason, rejections } = read as { reason: string; rejections: readonly unknown[] }
    expect(reason).toBe('invalid')
    expect(rejections).toHaveLength(1)
    expect(JSON.stringify(rejections)).not.toContain(save.players[0].id)
  })
})

describe('refusalMessages', () => {
  it('words a file that is not a save', () => {
    expect(refusalMessages({ ok: false, reason: 'not_a_save' })).toEqual([
      'This file isn’t an FM Squad Planner save.',
    ])
  })

  it('asks for a reload when the file is newer than the code', () => {
    expect(refusalMessages({ ok: false, reason: 'newer' })).toEqual([
      'This file was made by a newer version of FM Squad Planner. Reload the page to update, then import it again.',
    ])
  })

  it('lists each rejection through the shared formatter', () => {
    const save = newSave()
    save.players[0].name = ''
    const read = readSaveFile(envelope(save))
    const { rejections } = read as Extract<typeof read, { reason: 'invalid' }>

    expect(refusalMessages(read as Extract<typeof read, { ok: false }>)).toEqual(
      rejections.map(formatRejection),
    )
  })
})
