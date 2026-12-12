// The AI import prompt (ADR 0022 §§1, 5): a preamble, then the pinned
// package's format document verbatim. A package bump that changes the format
// fails here, so a stale prompt cannot ship.
import { renderFormatDocument } from '@thoross/fm-squad-planner-shared/import-format'
import { describe, expect, it } from 'vite-plus/test'
import { IMPORT_PROMPT, PROMPT_PREAMBLE } from '#lib/import/prompt.ts'

describe('the import prompt', () => {
  it('contains the current format document, verbatim', () => {
    expect(IMPORT_PROMPT).toContain(renderFormatDocument())
  })

  it('opens with the preamble', () => {
    expect(IMPORT_PROMPT.startsWith(PROMPT_PREAMBLE)).toBe(true)
  })
})

describe('the preamble', () => {
  it('sets the job: one fenced JSON array of one club’s squad, and nothing else', () => {
    expect(PROMPT_PREAMBLE).toMatch(/screenshots .* one club’s squad/)
    expect(PROMPT_PREAMBLE).toContain('one JSON array')
    expect(PROMPT_PREAMBLE).toContain('single fenced code block')
    expect(PROMPT_PREAMBLE).toContain('no other text')
  })

  it('merges a player seen in several screenshots into one object', () => {
    expect(PROMPT_PREAMBLE).toContain('One player, one object')
    expect(PROMPT_PREAMBLE).toContain('never repeat')
  })

  it('takes only what is visible, never knowledge of the real player', () => {
    expect(PROMPT_PREAMBLE).toContain('Only what is visible')
    expect(PROMPT_PREAMBLE).toContain('real player')
  })

  it('leaves out what can’t be read, except a best reading of the required fields', () => {
    expect(PROMPT_PREAMBLE).toContain('leave it out')
    for (const field of [
      'name',
      'positions',
      'current_ability_stars',
      'current_ability_scale',
      'potential_floor',
      'potential_ceiling',
    ]) {
      expect(PROMPT_PREAMBLE).toContain(`\`${field}\``)
    }
    expect(PROMPT_PREAMBLE).toContain('best reading')
  })

  it('allows no notes, inside the block or out', () => {
    expect(PROMPT_PREAMBLE).toContain('No notes')
    expect(PROMPT_PREAMBLE).toContain('Unknown keys are errors')
  })

  it('names the screens that help, and says any subset works', () => {
    expect(PROMPT_PREAMBLE).toContain('squad view')
    expect(PROMPT_PREAMBLE).toContain('`selected_slot`')
    expect(PROMPT_PREAMBLE).toContain('registration screen')
    expect(PROMPT_PREAMBLE).toContain('`counts_as_foreign`')
    expect(PROMPT_PREAMBLE).toContain('any subset')
  })
})
