// Role short forms: every code FM26's squad export was seen to write.
import { describe, expect, it } from 'vite-plus/test'
import { roleShort } from '#lib/depth-chart/role-short.ts'

describe('a role’s short form', () => {
  it.each([
    ['No-Nonsense Goalkeeper', 'NGK'],
    ['No-Nonsense Centre-Back', 'NCB'],
    ['Centre-Back', 'CB'],
    ['Wing-Back', 'WB'],
    ['Inside Wing-Back', 'IWB'],
    ['Full-Back', 'FB'],
    ['Winger', 'W'],
    ['Wide Midfielder', 'WM'],
    ['Wide Central Midfielder', 'WCM'],
    ['Inside Forward', 'IF'],
    ['Central Midfielder', 'CM'],
    ['Channel Midfielder', 'CHM'],
    ['Channel Forward', 'CHF'],
    ['Target Forward', 'TF'],
    ['Advanced Playmaker', 'AP'],
    ['Poacher', 'P'],
    ['Overlapping Centre-Back', 'OCB'],
    ['Advanced Centre-Back', 'ACB'],
    ['Box-to-Box Midfielder', 'BBM'],
  ])('writes %s as %s', (name, short) => {
    expect(roleShort(name)).toBe(short)
  })
})
