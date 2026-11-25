// The formation field view: the chart drawn as a pitch (spec story 70). Each
// position group has a shape and its band's colour, so the shape tells groups
// apart within a band and colour is never the only cue.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { PositionGroup } from '@thoross/fm-squad-planner-shared/catalogue'
import { positionsOf } from '#lib/formations/edits.ts'
import { PITCH } from '@thoross/fm-squad-planner-design-system'
import { chartOf } from './operations.ts'
import { inPosition } from './place.ts'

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

/** Each shape in a 24-unit box, centred. */
export const SHAPE_PATHS: Readonly<Record<Shape, string>> = {
  square: 'M3 3h18v18H3z',
  circle: 'M12 2a10 10 0 1 0 0.001 0z',
  diamond: 'M12 1l11 11-11 11L1 12z',
  triangle: 'M12 2l11 20H1z',
}

export interface FieldSpot {
  readonly positionId: string
  readonly code: string
  readonly group: string
  readonly band: Band
  readonly shape: Shape
  /** The first choice's name, or `null` while the position is empty. */
  readonly first: string | null
}

/**
 * A formation laid out as FM's tactics screen: the pitch's rows, attack at
 * the top, with the formation's positions in their places and a gap
 * (`null`) everywhere else. Rows the formation leaves empty are dropped.
 */
export function fieldOf(save: SaveBundle, formationId: string): (FieldSpot | null)[][] {
  const chart = chartOf(save, formationId)
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  const positions = new Map(positionsOf(save, formationId).map((p) => [p.slot_code, p]))
  return PITCH.map((row) =>
    row.map((code) => {
      const position = code === null ? undefined : positions.get(code)
      if (position === undefined) {
        return null
      }
      const first = inPosition(chart, position.id)[0]
      return {
        positionId: position.id,
        code: position.slot_code,
        group: position.position_group,
        ...GROUP_STYLE[position.position_group],
        first: first === undefined ? null : names.get(first.player_id)!,
      }
    }),
  ).filter((row) => row.some((spot) => spot !== null))
}
