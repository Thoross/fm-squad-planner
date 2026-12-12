// Decoding a picked file (ADR 0014 §1): the extension picks the adapter, an
// adapter only converts, and validation runs once after whichever ran.
import { describe, expect, it, vi } from 'vite-plus/test'
import { ADAPTERS, decodeFile, type ImportAdapter } from '#lib/import/decode.ts'

const HEADER =
  'name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling'

const csv = (...lines: string[]) =>
  new File([[HEADER, ...lines].join('\n')], 'squad.csv', { type: 'text/csv' })

describe('the canonical adapters', () => {
  it('are CSV and JSON, chosen by extension', () => {
    expect(ADAPTERS.map((a) => [a.id, a.extensions])).toEqual([
      ['canonical-csv', ['.csv']],
      ['canonical-json', ['.json']],
    ])
  })

  it('return the rows unvalidated', async () => {
    const decoded = await ADAPTERS[1]!.decode(new File(['[{"name": 3}]'], 'x.json'))

    expect(decoded).toEqual({ ok: true, rows: [{ name: 3 }] })
  })
})

describe('decoding a file', () => {
  it('validates every row once, keeping each in file order with its place', async () => {
    const parsed = await decodeFile(
      csv('Ann Able,DC,3,first_team,3,4', 'Bad Row,DC,9,first_team,3,4'),
    )

    expect(parsed.ok).toBe(true)
    if (!parsed.ok) {
      return
    }
    expect(parsed.file.name).toBe('squad.csv')
    expect(parsed.file.rows).toEqual([
      {
        index: 0,
        raw: expect.objectContaining({ name: 'Ann Able' }),
        row: {
          name: 'Ann Able',
          positions: ['DC'],
          current_ability_stars: 3,
          current_ability_scale: 'first_team',
          potential_floor: 3,
          potential_ceiling: 4,
        },
        rejections: [],
      },
      {
        index: 1,
        raw: expect.objectContaining({ name: 'Bad Row' }),
        row: null,
        rejections: [expect.objectContaining({ index: 1, path: ['current_ability_stars'] })],
      },
    ])
  })

  it('reads JSON the same way', async () => {
    const parsed = await decodeFile(
      new File(
        [
          JSON.stringify([
            {
              name: 'Ann Able',
              positions: ['DC'],
              current_ability_stars: 3,
              current_ability_scale: 'first_team',
              potential_floor: 3,
              potential_ceiling: 4,
            },
          ]),
        ],
        'SQUAD.JSON',
      ),
    )

    expect(parsed.ok && parsed.file.rows[0]!.row?.name).toBe('Ann Able')
  })

  it('refuses an unknown extension, naming the accepted types', async () => {
    expect(await decodeFile(new File(['x'], 'squad.rtf'))).toEqual({
      ok: false,
      errors: [
        { message: 'squad.rtf isn’t a file this can read. Pick a .csv or .json file.', line: null },
      ],
    })
  })

  it('refuses a file with no extension the same way', async () => {
    const decoded = await decodeFile(new File(['x'], 'squad'))

    expect(decoded.ok).toBe(false)
  })

  it('refuses an unreadable file whole, with the decoder’s errors', async () => {
    expect(await decodeFile(new File(['nam,x\n1,2'], 'squad.csv'))).toEqual({
      ok: false,
      errors: [{ message: 'Unknown columns: nam, x.', line: 1 }],
    })
  })

  it('never sniffs content: the extension alone picks the adapter', async () => {
    const decode = vi.fn<ImportAdapter['decode']>().mockResolvedValue({ ok: true, rows: [] })
    const adapters: ImportAdapter[] = [{ id: 'canonical-json', extensions: ['.txt'], decode }]

    const parsed = await decodeFile(new File(['name,positions'], 'a.txt'), adapters)

    expect(decode).toHaveBeenCalledOnce()
    expect(parsed).toEqual({ ok: true, file: { name: 'a.txt', rows: [] } })
  })
})
