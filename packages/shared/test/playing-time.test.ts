/**
 * The playing-time categories, pinned as captured from FM26 on 2026-11-13.
 */
import { describe, expect, it } from 'vite-plus/test'
import {
  PLAYING_TIME_CATALOGUE,
  PLAYING_TIME_CATEGORIES,
  playingTimeCategoriesFor,
  playingTimeLabelOf,
} from '../src/catalogue/index.js'

const labels = (codes: readonly string[]) => codes.map((code) => playingTimeLabelOf(code))

describe('the playing-time categories', () => {
  it('holds the 14 in FM order, goalkeeper block before outfield block', () => {
    expect(labels(PLAYING_TIME_CATEGORIES)).toEqual([
      'Star Player',
      'Important Player',
      'First-Choice Goalkeeper',
      'Cup Goalkeeper',
      'Backup',
      'Regular Starter',
      'Squad Player',
      'Impact Sub',
      'Fringe Player',
      'Breakthrough Prospect',
      'Future Prospect',
      'Youngster',
      'Emergency Backup',
      'Surplus to Requirements',
    ])
  })

  it('gives a goalkeeper the 10 FM shows on a keeper, in order', () => {
    expect(labels(playingTimeCategoriesFor('GK'))).toEqual([
      'Star Player',
      'Important Player',
      'First-Choice Goalkeeper',
      'Cup Goalkeeper',
      'Backup',
      'Breakthrough Prospect',
      'Future Prospect',
      'Youngster',
      'Emergency Backup',
      'Surplus to Requirements',
    ])
  })

  it('gives everyone else the 11 FM shows on an outfield player, in order', () => {
    const outfield = [
      'Star Player',
      'Important Player',
      'Regular Starter',
      'Squad Player',
      'Impact Sub',
      'Fringe Player',
      'Breakthrough Prospect',
      'Future Prospect',
      'Youngster',
      'Emergency Backup',
      'Surplus to Requirements',
    ]
    expect(labels(playingTimeCategoriesFor('DC'))).toEqual(outfield)
    expect(labels(playingTimeCategoriesFor(null))).toEqual(outfield)
  })

  it('has unique codes and labels, and snake_case codes', () => {
    const codes = PLAYING_TIME_CATALOGUE.map((entry) => entry.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(new Set(PLAYING_TIME_CATALOGUE.map((entry) => entry.label)).size).toBe(codes.length)
    for (const code of codes) expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/u)
  })
})
