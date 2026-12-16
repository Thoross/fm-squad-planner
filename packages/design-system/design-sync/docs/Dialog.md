For one decision: _Add player_, change password, take over a club. The title is a question or the action (_Delete account?_, _Add player_); the footer holds the actions, the default button last.

- Show it open in a design with `{"open": true}` on `Dialog`. `DialogTrigger` is its own button; write its label inside it.
- An irreversible step (delete account, losing unsent changes) uses `AlertDialog`, which can't be dismissed by clicking outside.
- When the step destroys something the user could keep a copy of, offer the copy as a third action between Cancel and the destructive one: _Cancel_, _Export it first_, _Replace save_. It is an `outline` button and doesn't close the dialog on its own; the destructive button stays last. In Figma this is `AlertDialog` with `Buttons=3`.
