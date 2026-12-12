Drawn exactly as FM draws them: gold, grey and hollow, with no chip, hatching or extra glyph.

- `rating` is one of `{ "kind": "current_ability", "stars": 3.5, "scale": "first_team" | "youth" }`, `{ "kind": "potential_ability", "floor": 2, "ceiling": 4.5 }` or `{ "kind": "average", "value": 3.2, "count": 11 }`. Stars are halves from 0.5 to 5; a stored 0 draws as half a star.
- `size` is `sm` (dense lists, option rows), `md` (the squad table, the depth chart; the default) or `lg` (player detail, the sliders).
- Grey is youth scale in a current-ability column and headroom in a potential column; the column tells them apart.
- The short form (`3.5 FT`, `2 Y`, `2–4.5`) is the accessible name and shows on hover and focus.

To set a rating, use `CurrentAbilityField` or `PotentialField`, not Stars.
