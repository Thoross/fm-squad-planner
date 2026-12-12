#!/usr/bin/env node
/**
 * Generates `src/catalogue/nations.json` — **run once, then frozen** (client
 * ADR 0013). The file is committed and is the source of truth; this script is
 * kept so its provenance is readable, not so it is re-run on every build. A
 * re-run that changes the file is a decision, reviewed like any other.
 *
 * - **Codes:** every ISO 3166-1 alpha-2 code (from `i18n-iso-countries`,
 *   which already carries `XK`), plus FM's four home nations as ISO 3166-2
 *   (`GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`), **minus `GB`**: FM has no
 *   UK nation.
 * - **Names:** CLDR English via `Intl.DisplayNames`, with the hand fixes in
 *   `NAME_FIXES`. Never asked of the browser at runtime.
 * - **`short`:** FIFA's trigramme where FIFA (or a confederation) has one,
 *   otherwise ISO alpha-3. Display only — never stored, never matched.
 *   `FIFA_CODES` is the code column of Wikipedia's "List of FIFA country
 *   codes" (member and non-member tables) as read on 2026-11-11; a code equal
 *   to the nation's ISO alpha-3 is taken directly, and `FIFA_OVERRIDES`
 *   covers the ones that differ.
 * - **`aliases`:** search-only alternative names. Import matches on the code,
 *   never on a name.
 *
 * Usage: node scripts/generate-nations.mjs
 */
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import countries from 'i18n-iso-countries'

const FIFA_CODES = new Set(
  'AFG AIA ALB ALG AND ANG ARG ARM ARU ASA ATG AUS AUT AZE BAH BAN BDI BEL BEN BER BES BFA BHR BHU BIH BLR BLZ BOE BOL BOT BRA BRB BRU BUL CAM CAN CAY CGO CHA CHI CHN CIV CMR COD COK COL COM CPV CRC CRO CTA CUB CUW CYP CZE DEN DJI DMA DOM ECU EGY ENG EQG ERI ESP EST ETH FIJ FIN FRA FRO GAB GAM GEO GER GHA GIB GLP GNB GRE GRN GUA GUF GUI GUM GUY HAI HKG HON HUN IDN IND IRL IRN IRQ ISL ISR ITA JAM JOR JPN KAZ KEN KGZ KIR KOR KOS KSA KUW LAO LBN LBR LBY LCA LES LIE LTU LUX LVA MAC MAD MAF MAR MAS MDA MDV MEX MKD MLI MLT MNE MNG MNP MOZ MRI MSR MTN MTQ MWI MYA NAM NCA NCL NED NEP NGA NIG NIR NIU NMI NOR NZL OMA PAK PAN PAR PER PHI PLE PNG POL POR PRK PUR QAT REU ROU RSA RUS RWA SAM SCO SDN SEN SEY SGP SKN SLE SLV SMA SMN SMR SOL SOM SRB SRI SSD STP SUI SUR SVK SVN SWE SWZ SXM SYR TAH TAN TCA TGA THA TJK TKM TLS TOG TPE TRI TUN TUR TUV UAE UGA UKR URU USA UZB VAN VEN VGB VIE VIN VIR WAL YEM ZAM ZAN ZIM '
    .trim()
    .split(' '),
)

/** ISO alpha-2 (or home-nation code) → FIFA trigramme, where it is not the alpha-3. */
const FIFA_OVERRIDES = {
  DZ: 'ALG',
  AO: 'ANG',
  AW: 'ARU',
  AS: 'ASA',
  BS: 'BAH',
  BD: 'BAN',
  BM: 'BER',
  BT: 'BHU',
  BW: 'BOT',
  BN: 'BRU',
  BG: 'BUL',
  KH: 'CAM',
  KY: 'CAY',
  CG: 'CGO',
  TD: 'CHA',
  CL: 'CHI',
  CR: 'CRC',
  HR: 'CRO',
  CF: 'CTA',
  DK: 'DEN',
  GQ: 'EQG',
  FJ: 'FIJ',
  GM: 'GAM',
  DE: 'GER',
  GR: 'GRE',
  GD: 'GRN',
  GT: 'GUA',
  GN: 'GUI',
  HT: 'HAI',
  HN: 'HON',
  XK: 'KOS',
  SA: 'KSA',
  KW: 'KUW',
  LS: 'LES',
  MG: 'MAD',
  MY: 'MAS',
  MU: 'MRI',
  MR: 'MTN',
  MM: 'MYA',
  NI: 'NCA',
  NL: 'NED',
  NP: 'NEP',
  NE: 'NIG',
  MP: 'NMI',
  OM: 'OMA',
  PY: 'PAR',
  PH: 'PHI',
  PS: 'PLE',
  PT: 'POR',
  PR: 'PUR',
  ZA: 'RSA',
  WS: 'SAM',
  SC: 'SEY',
  KN: 'SKN',
  SX: 'SMA',
  MF: 'SMN',
  SB: 'SOL',
  LK: 'SRI',
  CH: 'SUI',
  PF: 'TAH',
  TZ: 'TAN',
  TO: 'TGA',
  TG: 'TOG',
  TW: 'TPE',
  TT: 'TRI',
  AE: 'UAE',
  UY: 'URU',
  VU: 'VAN',
  VN: 'VIE',
  VC: 'VIN',
  ZM: 'ZAM',
  ZW: 'ZIM',
  'GB-ENG': 'ENG',
  'GB-SCT': 'SCO',
  'GB-WLS': 'WAL',
  'GB-NIR': 'NIR',
}

/** CLDR's English name where it reads wrong for a football nation. */
const NAME_FIXES = {
  CD: 'DR Congo',
  CG: 'Congo',
  PS: 'Palestine',
  MM: 'Myanmar',
  HK: 'Hong Kong',
  MO: 'Macau',
}

const HOME_NATIONS = {
  'GB-ENG': 'England',
  'GB-SCT': 'Scotland',
  'GB-WLS': 'Wales',
  'GB-NIR': 'Northern Ireland',
}

/** Search-only names: the ones FM, FIFA or everyday use reach for instead. */
const ALIASES = {
  AE: ['UAE'],
  BA: ['Bosnia'],
  BO: ['Bolivia'],
  CD: ['Congo DR', 'Zaire', 'Congo - Kinshasa'],
  CG: ['Congo - Brazzaville'],
  CI: ['Ivory Coast'],
  CN: ['China PR'],
  CV: ['Cape Verde'],
  CZ: ['Czech Republic'],
  IE: ['Republic of Ireland', 'Ireland'],
  IR: ['Iran'],
  KP: ['North Korea', 'Korea DPR'],
  KR: ['South Korea', 'Korea Republic'],
  LA: ['Laos'],
  MK: ['Macedonia', 'FYR Macedonia'],
  MM: ['Burma'],
  NL: ['Holland'],
  PS: ['Palestinian Territories'],
  RU: ['Russia'],
  SY: ['Syria'],
  SZ: ['Swaziland'],
  TL: ['East Timor'],
  TR: ['Turkey'],
  TW: ['Chinese Taipei'],
  US: ['USA', 'United States of America'],
  VA: ['Holy See'],
  VE: ['Venezuela'],
  VN: ['Viet Nam'],
}

const cldr = new Intl.DisplayNames(['en'], { type: 'region' })

function shortOf(code) {
  if (FIFA_OVERRIDES[code] !== undefined) return FIFA_OVERRIDES[code]
  const alpha3 = countries.alpha2ToAlpha3(code)
  if (alpha3 === undefined) throw new Error(`no alpha-3 for ${code}`)
  return alpha3 // FIFA's own code when it equals the alpha-3, else the fallback
}

const iso = Object.keys(countries.getAlpha2Codes()).filter((code) => code !== 'GB')
const nations = [
  ...iso.map((code) => ({ code, name: NAME_FIXES[code] ?? cldr.of(code) })),
  ...Object.entries(HOME_NATIONS).map(([code, name]) => ({ code, name })),
]
  .map(({ code, name }) => {
    const aliases = (ALIASES[code] ?? []).filter((alias) => alias !== name)
    return { code, name, short: shortOf(code), aliases }
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'en'))

const unusedFifa = [...FIFA_CODES].filter(
  (fifa) => !nations.some((nation) => nation.short === fifa),
)
console.log(`${nations.length} nations; FIFA codes with no nation: ${unusedFifa.join(' ')}`)

const root = dirname(dirname(fileURLToPath(import.meta.url)))
await writeFile(
  join(root, 'src/catalogue/nations.json'),
  JSON.stringify(nations, null, '\t') + '\n',
)
