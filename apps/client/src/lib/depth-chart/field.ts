// The depth chart's pitch (ADR 0029 §1, spec story 70): the formation's
// positions in FM's lines, attack first, and where an arrow key goes between
// them. Each position group has a band, and the squad screen also draws each
// group's shape, so colour is never the only cue.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { PositionGroup, SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { positionsOf } from '#lib/formations/edits.ts'
import { PITCH } from '@thoross/fm-squad-planner-design-system/values'

export type Band = 'keeper' | 'defence' | 'midfield' | 'attack'
export type Shape = 'square' | 'circle' | 'diamond' | 'triangle'

/**
 * Every position group's band and shape, keyed by the package's group names
 * (a spec holds the keys to `POSITION_GROUPS`, so no second spelling can
 * drift): wide groups are diamonds, central
 * ones circles, and each band's remaining group a square, the striker a
 * triangle.
 */
export const GROUP_STYLE: Readonly<Record<PositionGroup, { band: Band; shape: Shape }>> = {
  Goalkeeper: { band: 'keeper', shape: 'square' },
  'Centre-Back': { band: 'defence', shape: 'circle' },
  'Full-Back': { band: 'defence', shape: 'square' },
  'Wing-Back': { band: 'defence', shape: 'diamond' },
  'Defensive Midfield': { band: 'midfield', shape: 'square' },
  'Central Midfield': { band: 'midfield', shape: 'circle' },
  'Wide Midfield': { band: 'midfield', shape: 'diamond' },
  'Attacking Midfield': { band: 'attack', shape: 'circle' },
  Winger: { band: 'attack', shape: 'diamond' },
  Striker: { band: 'attack', shape: 'triangle' },
}

/** Each slot code's name, as the position panel heads it: `DL` is "Left back" (Figma 22-2). */
export const SLOT_NAMES: Readonly<Record<SlotCode, string>> = {
  GK: 'Goalkeeper',
  DC: 'Centre back',
  DCR: 'Right centre back',
  DCL: 'Left centre back',
  DR: 'Right back',
  DL: 'Left back',
  WBR: 'Right wing back',
  WBL: 'Left wing back',
  DM: 'Defensive midfielder',
  DMR: 'Right defensive midfielder',
  DML: 'Left defensive midfielder',
  MC: 'Central midfielder',
  MCR: 'Right central midfielder',
  MCL: 'Left central midfielder',
  MR: 'Right midfielder',
  ML: 'Left midfielder',
  AMC: 'Attacking midfielder',
  AMCR: 'Right attacking midfielder',
  AMCL: 'Left attacking midfielder',
  AMR: 'Right winger',
  AML: 'Left winger',
  ST: 'Striker',
  STR: 'Right striker',
  STL: 'Left striker',
}

/** Each shape in a 24-unit box, centred. */
export const SHAPE_PATHS: Readonly<Record<Shape, string>> = {
  square: 'M3 3h18v18H3z',
  circle: 'M12 2a10 10 0 1 0 0.001 0z',
  diamond: 'M12 1l11 11-11 11L1 12z',
  triangle: 'M12 2l11 20H1z',
}

/** One position on the pitch. */
export interface PitchSpot {
  readonly positionId: string
  readonly code: string
  readonly band: Band
  /** Its first grid track on the PitchLine: FM's five columns, three tracks each. */
  readonly track: number
}

/**
 * A formation laid out as FM's tactics screen: one line per `PITCH` row the
 * formation uses, attack first, each line's positions left to right in their
 * columns. With the centre column empty, the side-of-centre ones move a third
 * of a column in, so a back four or a pair of strikers is evenly spaced.
 */
export function pitchOf(save: SaveBundle, formationId: string): PitchSpot[][] {
  const positions = new Map(positionsOf(save, formationId).map((p) => [p.slot_code, p]))
  return PITCH.map((row) => {
    // Every PITCH row has a centre code.
    const centreEmpty = !positions.has(row[2]!)
    return row.flatMap((code, column) => {
      const position = code === null ? undefined : positions.get(code)
      const inward = centreEmpty ? ([0, 1, 0, -1, 0] as const)[column] : 0
      return position === undefined
        ? []
        : [
            {
              positionId: position.id,
              code: position.slot_code,
              band: GROUP_STYLE[position.position_group].band,
              track: column * 3 + 1 + inward,
            },
          ]
    })
  }).filter((line) => line.length > 0)
}

/**
 * Where an arrow, Home or End takes focus from `positionId` (ADR 0029 §1):
 * ←/→ along its line, ↑/↓ to the card in the next line nearest where this one
 * sits (by its track; a tie goes left), Home and End to the first and last card.
 * Edges stay put. Other keys: `null`.
 */
export function pitchMove(
  lines: readonly (readonly PitchSpot[])[],
  positionId: string,
  key: string,
): string | null {
  const row = lines.findIndex((line) => line.some((spot) => spot.positionId === positionId))
  const col = lines[row].findIndex((spot) => spot.positionId === positionId)
  const nearestIn = (to: number) => {
    const line = lines[Math.max(0, Math.min(lines.length - 1, to))]
    const at = lines[row][col].track
    let best = 0
    line.forEach((spot, index) => {
      if (Math.abs(spot.track - at) < Math.abs(line[best].track - at)) {
        best = index
      }
    })
    return line[best].positionId
  }
  switch (key) {
    case 'ArrowLeft':
      return lines[row][Math.max(0, col - 1)].positionId
    case 'ArrowRight':
      return lines[row][Math.min(lines[row].length - 1, col + 1)].positionId
    case 'ArrowUp':
      return nearestIn(row - 1)
    case 'ArrowDown':
      return nearestIn(row + 1)
    case 'Home':
      return lines[0][0].positionId
    case 'End':
      return lines.at(-1)!.at(-1)!.positionId
    default:
      return null
  }
}
