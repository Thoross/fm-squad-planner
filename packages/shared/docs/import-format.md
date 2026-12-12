# The canonical import format

This file is generated from `@thoross/fm-squad-planner-shared`'s
`./import-format`. Do not edit it by hand.

A squad import is **one file of players**, in CSV or JSON. Both forms hold the
same rows: one row is one player, and its fields are the player's own, plus
`selected_slot`, which places the starting eleven and is never stored.

## Rules

- **Values are normalised, not FM's display text**: slot codes rather than
  `D (RC)`, plain numbers rather than `£1.2M`, dates as `YYYY-MM-DD`, and
  the vocabulary values below rather than FM's badges.
- **Money is the amount FM shows**, as a plain number. Nothing is converted.
  A value FM does not show (`Not for Sale`, `-`) is left empty.
- **Leave a field empty when FM does not show it.** Empty means "not supplied":
  a new player gets the default, an existing player keeps what is stored.
- **Unknown fields are an error.** Use exactly the field names below.
- The badges `Lst`, `Wnt`, `Rst`, `Ctr` and `U19` have no field and are left out.
- There is no `id`, no club and no season: an import targets the active club.
- **Ability imported from screenshots cannot be trusted.** Every import is
  reviewed before anything is saved.

## Fields

| Field | Required | FM column | Value |
|---|---|---|---|
| `name` | yes | Player | The name as FM shows it. |
| `positions` | yes | Position | Slot codes, at least one. FM's `D (RC), WB (R)` is `DCR`, `DCL`, `WBR`. |
| `current_ability_stars` | yes | Ability | Stars, 0–5 in half steps (`3.5`). Gold stars are never above the potential ceiling. |
| `current_ability_scale` | yes | Ability (star colour) | `first_team` for gold stars, `youth` for grey. |
| `potential_floor` | yes | Potential | The lower end of the potential range, in stars. |
| `potential_ceiling` | yes | Potential | The upper end, in stars; never below the floor. One star figure goes in both. |
| `best_position` | no | Best Pos | One base position, with no side: `DC`, not `DCR`. A side slot is accepted and folded into its centre. |
| `best_role` | no | Best Role | FM's abbreviation exactly as shown (`NGK`, `CHF`). |
| `age` | no | Age | Whole years, 14–50. |
| `nationality` | no | Nation | A nation code from the table below — never `GB`. |
| `playing_time` | no | Playing Time | The code for FM's label, from the table below: `Star Player` is `star_player`. Goalkeeper and outfield categories differ, and need `best_position`. |
| `contract_expiry` | no | Expires | `YYYY-MM-DD`. |
| `contract_type` | no | inferred | From `Ama`, the youth badge and an absent wage. Defaults to `full_time` on a new player. |
| `ownership` | no | Inf (`Loa`) | `on_loan` for a player loaned in. Defaults to `owned`. |
| `homegrown_status` | no | Home-Grown Status | Defaults to `none`. |
| `counts_as_foreign` | no | the registration screen | `true` if the column marking a foreign or non-EU place marks the player, `false` if it does not; empty if the screen does not show one. Never worked out from `nationality`. |
| `transfer_value_low` | no | Transfer Value | A plain number in the amount FM shows. A single figure goes in both ends. |
| `transfer_value_high` | no | Transfer Value | The upper end; never below the low. |
| `wage_amount` | no | Wage | A plain number in the amount FM shows. Empty when there is no wage. |
| `wage_period` | no | Wage | Required whenever a wage is given. |
| `hierarchy` | no | Hierarchy | Defaults to `other`. |
| `selected_slot` | no | the current lineup | The slot code the player is picked at in the starting eleven; empty for everyone else. Need not be one of their `positions`. Places the eleven on the depth chart and is never stored on the player. |

## Vocabularies

- `current_ability_scale`: `first_team`, `youth`
- `contract_type`: `youth`, `amateur`, `part_time`, `full_time`
- `ownership`: `owned`, `on_loan`, `loaned_out`
- `homegrown_status`: `trained_at_club`, `trained_in_country`, `none`
- `wage_period`: `per_week`, `per_annum`
- `hierarchy`: `team_leader`, `highly_influential`, `influential`, `other`

## CSV

- RFC 4180, UTF-8, with a **header row of field names** in any order.
- An empty cell is "not supplied"; an optional column may be left out entirely.
- `positions` is the only list, written in one cell separated by `;`: `DCR;DCL;WBR`.
- Numbers are plain: `1200000`, `3.5` — no separators, symbols or units.
- Booleans are `true` or `false`; a spreadsheet's `TRUE` and `FALSE` are accepted.

```csv
name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling,best_position,best_role,age,nationality,playing_time,contract_expiry,contract_type,homegrown_status,counts_as_foreign,transfer_value_low,transfer_value_high,wage_amount,wage_period,hierarchy,selected_slot
Martin Ødegaard,AMC;MC,4.5,first_team,4.5,5,AMC,AP,27,NO,star_player,2028-06-30,,,true,90000000,110000000,240000,per_week,team_leader,AMC
Ethan Nwaneri,AMR;AMC,2,youth,3.5,4.5,,,18,GB-ENG,,,youth,trained_at_club,false,,,,,,
Jack Porter,GK,1,youth,2.5,3.5,,,,,,,,,,,,,,,
```

## JSON

A bare array of player objects. `positions` is an array; an absent key or
`null` is "not supplied".

```json
[
  {
    "name": "Martin Ødegaard",
    "positions": [
      "AMC",
      "MC"
    ],
    "current_ability_stars": 4.5,
    "current_ability_scale": "first_team",
    "potential_floor": 4.5,
    "potential_ceiling": 5,
    "best_position": "AMC",
    "best_role": "AP",
    "age": 27,
    "nationality": "NO",
    "playing_time": "star_player",
    "contract_expiry": "2028-06-30",
    "counts_as_foreign": true,
    "transfer_value_low": 90000000,
    "transfer_value_high": 110000000,
    "wage_amount": 240000,
    "wage_period": "per_week",
    "hierarchy": "team_leader",
    "selected_slot": "AMC"
  },
  {
    "name": "Ethan Nwaneri",
    "positions": [
      "AMR",
      "AMC"
    ],
    "current_ability_stars": 2,
    "current_ability_scale": "youth",
    "potential_floor": 3.5,
    "potential_ceiling": 4.5,
    "age": 18,
    "nationality": "GB-ENG",
    "contract_type": "youth",
    "homegrown_status": "trained_at_club",
    "counts_as_foreign": false
  },
  {
    "name": "Jack Porter",
    "positions": [
      "GK"
    ],
    "current_ability_stars": 1,
    "current_ability_scale": "youth",
    "potential_floor": 2.5,
    "potential_ceiling": 3.5
  }
]
```

## Slot codes

A `best_position` is a **base position** — the slot code with its side folded
away. There are 14: `GK`, `DL`, `DC`, `DR`, `WBL`, `WBR`, `DM`, `ML`, `MC`, `MR`, `AML`, `AMC`, `AMR`, `ST`.

| Slot code | Position group | Base position |
|---|---|---|
| `GK` | Goalkeeper | `GK` |
| `DC` | Centre-Back | `DC` |
| `DCR` | Centre-Back | `DC` |
| `DCL` | Centre-Back | `DC` |
| `DR` | Full-Back | `DR` |
| `DL` | Full-Back | `DL` |
| `WBR` | Wing-Back | `WBR` |
| `WBL` | Wing-Back | `WBL` |
| `DM` | Defensive Midfield | `DM` |
| `DMR` | Defensive Midfield | `DM` |
| `DML` | Defensive Midfield | `DM` |
| `MC` | Central Midfield | `MC` |
| `MCR` | Central Midfield | `MC` |
| `MCL` | Central Midfield | `MC` |
| `MR` | Wide Midfield | `MR` |
| `ML` | Wide Midfield | `ML` |
| `AMC` | Attacking Midfield | `AMC` |
| `AMCR` | Attacking Midfield | `AMC` |
| `AMCL` | Attacking Midfield | `AMC` |
| `AMR` | Winger | `AMR` |
| `AML` | Winger | `AML` |
| `ST` | Striker | `ST` |
| `STR` | Striker | `ST` |
| `STL` | Striker | `ST` |

## Playing-time categories

FM's label, as shown, and the code that goes in `playing_time`. FM offers a
goalkeeper and an outfield player different lists: a goalkeeper (best position
`GK`) may hold the `goalkeeper` and `any` categories, everyone else the
`outfield` and `any` ones. A row whose category does not fit its
`best_position` is refused. The prospect categories fit any age.

| FM label | Code | Fits |
|---|---|---|
| Star Player | `star_player` | any |
| Important Player | `important_player` | any |
| First-Choice Goalkeeper | `first_choice_goalkeeper` | goalkeeper |
| Cup Goalkeeper | `cup_goalkeeper` | goalkeeper |
| Backup | `backup` | goalkeeper |
| Regular Starter | `regular_starter` | outfield |
| Squad Player | `squad_player` | outfield |
| Impact Sub | `impact_sub` | outfield |
| Fringe Player | `fringe_player` | outfield |
| Breakthrough Prospect | `breakthrough_prospect` | any |
| Future Prospect | `future_prospect` | any |
| Youngster | `youngster` | any |
| Emergency Backup | `emergency_backup` | any |
| Surplus to Requirements | `surplus_to_requirements` | any |

## Nation codes

ISO 3166-1 alpha-2, plus Kosovo as `XK` and FM's four home nations as
`GB-ENG`, `GB-SCT`, `GB-WLS` and `GB-NIR`. There is **no `GB`**. FM's
own three-letter codes (`ENG`, `BRA`) are not accepted.

| Code | Nation | Also known as |
|---|---|---|
| `AF` | Afghanistan |  |
| `AX` | Åland Islands |  |
| `AL` | Albania |  |
| `DZ` | Algeria |  |
| `AS` | American Samoa |  |
| `AD` | Andorra |  |
| `AO` | Angola |  |
| `AI` | Anguilla |  |
| `AQ` | Antarctica |  |
| `AG` | Antigua & Barbuda |  |
| `AR` | Argentina |  |
| `AM` | Armenia |  |
| `AW` | Aruba |  |
| `AU` | Australia |  |
| `AT` | Austria |  |
| `AZ` | Azerbaijan |  |
| `BS` | Bahamas |  |
| `BH` | Bahrain |  |
| `BD` | Bangladesh |  |
| `BB` | Barbados |  |
| `BY` | Belarus |  |
| `BE` | Belgium |  |
| `BZ` | Belize |  |
| `BJ` | Benin |  |
| `BM` | Bermuda |  |
| `BT` | Bhutan |  |
| `BO` | Bolivia |  |
| `BA` | Bosnia & Herzegovina | Bosnia |
| `BW` | Botswana |  |
| `BV` | Bouvet Island |  |
| `BR` | Brazil |  |
| `IO` | British Indian Ocean Territory |  |
| `VG` | British Virgin Islands |  |
| `BN` | Brunei |  |
| `BG` | Bulgaria |  |
| `BF` | Burkina Faso |  |
| `BI` | Burundi |  |
| `KH` | Cambodia |  |
| `CM` | Cameroon |  |
| `CA` | Canada |  |
| `CV` | Cape Verde |  |
| `BQ` | Caribbean Netherlands |  |
| `KY` | Cayman Islands |  |
| `CF` | Central African Republic |  |
| `TD` | Chad |  |
| `CL` | Chile |  |
| `CN` | China | China PR |
| `CX` | Christmas Island |  |
| `CC` | Cocos (Keeling) Islands |  |
| `CO` | Colombia |  |
| `KM` | Comoros |  |
| `CG` | Congo | Congo - Brazzaville |
| `CK` | Cook Islands |  |
| `CR` | Costa Rica |  |
| `CI` | Côte d’Ivoire | Ivory Coast |
| `HR` | Croatia |  |
| `CU` | Cuba |  |
| `CW` | Curaçao |  |
| `CY` | Cyprus |  |
| `CZ` | Czechia | Czech Republic |
| `DK` | Denmark |  |
| `DJ` | Djibouti |  |
| `DM` | Dominica |  |
| `DO` | Dominican Republic |  |
| `CD` | DR Congo | Congo DR, Zaire, Congo - Kinshasa |
| `EC` | Ecuador |  |
| `EG` | Egypt |  |
| `SV` | El Salvador |  |
| `GB-ENG` | England |  |
| `GQ` | Equatorial Guinea |  |
| `ER` | Eritrea |  |
| `EE` | Estonia |  |
| `SZ` | Eswatini | Swaziland |
| `ET` | Ethiopia |  |
| `FK` | Falkland Islands |  |
| `FO` | Faroe Islands |  |
| `FJ` | Fiji |  |
| `FI` | Finland |  |
| `FR` | France |  |
| `GF` | French Guiana |  |
| `PF` | French Polynesia |  |
| `TF` | French Southern Territories |  |
| `GA` | Gabon |  |
| `GM` | Gambia |  |
| `GE` | Georgia |  |
| `DE` | Germany |  |
| `GH` | Ghana |  |
| `GI` | Gibraltar |  |
| `GR` | Greece |  |
| `GL` | Greenland |  |
| `GD` | Grenada |  |
| `GP` | Guadeloupe |  |
| `GU` | Guam |  |
| `GT` | Guatemala |  |
| `GG` | Guernsey |  |
| `GN` | Guinea |  |
| `GW` | Guinea-Bissau |  |
| `GY` | Guyana |  |
| `HT` | Haiti |  |
| `HM` | Heard & McDonald Islands |  |
| `HN` | Honduras |  |
| `HK` | Hong Kong |  |
| `HU` | Hungary |  |
| `IS` | Iceland |  |
| `IN` | India |  |
| `ID` | Indonesia |  |
| `IR` | Iran |  |
| `IQ` | Iraq |  |
| `IE` | Ireland | Republic of Ireland |
| `IM` | Isle of Man |  |
| `IL` | Israel |  |
| `IT` | Italy |  |
| `JM` | Jamaica |  |
| `JP` | Japan |  |
| `JE` | Jersey |  |
| `JO` | Jordan |  |
| `KZ` | Kazakhstan |  |
| `KE` | Kenya |  |
| `KI` | Kiribati |  |
| `XK` | Kosovo |  |
| `KW` | Kuwait |  |
| `KG` | Kyrgyzstan |  |
| `LA` | Laos |  |
| `LV` | Latvia |  |
| `LB` | Lebanon |  |
| `LS` | Lesotho |  |
| `LR` | Liberia |  |
| `LY` | Libya |  |
| `LI` | Liechtenstein |  |
| `LT` | Lithuania |  |
| `LU` | Luxembourg |  |
| `MO` | Macau |  |
| `MG` | Madagascar |  |
| `MW` | Malawi |  |
| `MY` | Malaysia |  |
| `MV` | Maldives |  |
| `ML` | Mali |  |
| `MT` | Malta |  |
| `MH` | Marshall Islands |  |
| `MQ` | Martinique |  |
| `MR` | Mauritania |  |
| `MU` | Mauritius |  |
| `YT` | Mayotte |  |
| `MX` | Mexico |  |
| `FM` | Micronesia |  |
| `MD` | Moldova |  |
| `MC` | Monaco |  |
| `MN` | Mongolia |  |
| `ME` | Montenegro |  |
| `MS` | Montserrat |  |
| `MA` | Morocco |  |
| `MZ` | Mozambique |  |
| `MM` | Myanmar | Burma |
| `NA` | Namibia |  |
| `NR` | Nauru |  |
| `NP` | Nepal |  |
| `NL` | Netherlands | Holland |
| `NC` | New Caledonia |  |
| `NZ` | New Zealand |  |
| `NI` | Nicaragua |  |
| `NE` | Niger |  |
| `NG` | Nigeria |  |
| `NU` | Niue |  |
| `NF` | Norfolk Island |  |
| `KP` | North Korea | Korea DPR |
| `MK` | North Macedonia | Macedonia, FYR Macedonia |
| `GB-NIR` | Northern Ireland |  |
| `MP` | Northern Mariana Islands |  |
| `NO` | Norway |  |
| `OM` | Oman |  |
| `PK` | Pakistan |  |
| `PW` | Palau |  |
| `PS` | Palestine | Palestinian Territories |
| `PA` | Panama |  |
| `PG` | Papua New Guinea |  |
| `PY` | Paraguay |  |
| `PE` | Peru |  |
| `PH` | Philippines |  |
| `PN` | Pitcairn Islands |  |
| `PL` | Poland |  |
| `PT` | Portugal |  |
| `PR` | Puerto Rico |  |
| `QA` | Qatar |  |
| `RE` | Réunion |  |
| `RO` | Romania |  |
| `RU` | Russia |  |
| `RW` | Rwanda |  |
| `WS` | Samoa |  |
| `SM` | San Marino |  |
| `ST` | São Tomé & Príncipe |  |
| `SA` | Saudi Arabia |  |
| `GB-SCT` | Scotland |  |
| `SN` | Senegal |  |
| `RS` | Serbia |  |
| `SC` | Seychelles |  |
| `SL` | Sierra Leone |  |
| `SG` | Singapore |  |
| `SX` | Sint Maarten |  |
| `SK` | Slovakia |  |
| `SI` | Slovenia |  |
| `SB` | Solomon Islands |  |
| `SO` | Somalia |  |
| `ZA` | South Africa |  |
| `GS` | South Georgia & South Sandwich Islands |  |
| `KR` | South Korea | Korea Republic |
| `SS` | South Sudan |  |
| `ES` | Spain |  |
| `LK` | Sri Lanka |  |
| `BL` | St. Barthélemy |  |
| `SH` | St. Helena |  |
| `KN` | St. Kitts & Nevis |  |
| `LC` | St. Lucia |  |
| `MF` | St. Martin |  |
| `PM` | St. Pierre & Miquelon |  |
| `VC` | St. Vincent & Grenadines |  |
| `SD` | Sudan |  |
| `SR` | Suriname |  |
| `SJ` | Svalbard & Jan Mayen |  |
| `SE` | Sweden |  |
| `CH` | Switzerland |  |
| `SY` | Syria |  |
| `TW` | Taiwan | Chinese Taipei |
| `TJ` | Tajikistan |  |
| `TZ` | Tanzania |  |
| `TH` | Thailand |  |
| `TL` | Timor-Leste | East Timor |
| `TG` | Togo |  |
| `TK` | Tokelau |  |
| `TO` | Tonga |  |
| `TT` | Trinidad & Tobago |  |
| `TN` | Tunisia |  |
| `TR` | Türkiye | Turkey |
| `TM` | Turkmenistan |  |
| `TC` | Turks & Caicos Islands |  |
| `TV` | Tuvalu |  |
| `UM` | U.S. Outlying Islands |  |
| `VI` | U.S. Virgin Islands |  |
| `UG` | Uganda |  |
| `UA` | Ukraine |  |
| `AE` | United Arab Emirates | UAE |
| `US` | United States | USA, United States of America |
| `UY` | Uruguay |  |
| `UZ` | Uzbekistan |  |
| `VU` | Vanuatu |  |
| `VA` | Vatican City | Holy See |
| `VE` | Venezuela |  |
| `VN` | Vietnam | Viet Nam |
| `GB-WLS` | Wales |  |
| `WF` | Wallis & Futuna |  |
| `EH` | Western Sahara |  |
| `YE` | Yemen |  |
| `ZM` | Zambia |  |
| `ZW` | Zimbabwe |  |
