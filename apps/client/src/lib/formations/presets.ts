// The ten formation presets (ADR 0019 §§1–3): frozen copies kept in this repo,
// slots only. Choosing one copies its slots into a new formation, and nothing
// records where they came from.
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'

export interface FormationPreset {
  readonly name: string
  readonly slots: readonly SlotCode[]
}

const preset = (name: string, outfield: string): FormationPreset =>
  Object.freeze({
    name,
    slots: Object.freeze(['GK', ...outfield.split(' ')] as SlotCode[]),
  })

export const PRESETS: readonly FormationPreset[] = Object.freeze([
  preset('4-4-2', 'DL DCL DCR DR ML MCL MCR MR STL STR'),
  preset('4-2-3-1', 'DL DCL DCR DR DML DMR AML AMC AMR ST'),
  preset('4-3-3 (holding DM)', 'DL DCL DCR DR DM MCL MCR AML AMR ST'),
  preset('4-3-3 (flat three)', 'DL DCL DCR DR MCL MC MCR AML AMR ST'),
  preset('4-1-4-1', 'DL DCL DCR DR DM ML MCL MCR MR ST'),
  preset('4-4-1-1', 'DL DCL DCR DR ML MCL MCR MR AMC ST'),
  preset('4-4-2 diamond', 'DL DCL DCR DR DM MCL MCR AMC STL STR'),
  preset('3-5-2 (wing-backs)', 'DCL DC DCR WBL DM WBR MCL MCR STL STR'),
  preset('5-3-2 (wing-backs)', 'DCL DC DCR WBL WBR MCL MC MCR STL STR'),
  preset('3-4-3', 'DCL DC DCR ML MCL MCR MR AML AMR ST'),
])
