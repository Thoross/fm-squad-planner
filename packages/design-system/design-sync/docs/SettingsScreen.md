A pattern, not a component: how the system's parts make a settings screen. The client's save settings screen is built this way.

- **One sheet, no cards.** Each group is a `SettingsSection`: its title and one sentence on what it governs in the left column, its controls on the right. Sections stack with a hairline between them; below `lg` the column folds above the controls.
- **Headings say scope.** `level: 2` (`text-lg`) for groups that apply to the whole save; `level: 3` (`text-md`) for groups under a scoped heading, such as everything a season picker governs. Put that picker beside the scoped heading, never inside one section.
- **Rules first, readouts last.** Inputs that change rules (league, limits, toggles, budget) come before lists that report on them, so the keyboard path to a rule never runs through a roster.
- **Every limit is a `LimitField`.** The count sits beside its input and is the input's description. Say in the section's description which counts the limits measure.
- **A toggle speaks only when it changes something.** A ticked "count" box needs no description; an unticked one names who it exempts.
- **Answer unknowns in place with a `RadioGroup`** (`orientation: "horizontal"`, labelled "<name> counts as foreign"). Keep the group for the rest of the visit once answered: arrow keys answer as they move, so a group that disappeared would commit the first option it passed.
- **Changes save as they are made.** There is no Save button, so no primary button on the screen.
- **An empty list says how to fill it**: _Nobody is exempt. Untick a group under Who counts to leave it out._
