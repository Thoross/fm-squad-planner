For one decision: _Add player_, change password, take over a club. The title is a question or the action (_Delete account?_, _Add player_); the footer holds the actions, the default button last.

- Show it open in a design with `{"open": true}` on `Dialog`. `DialogTrigger` is its own button; write its label inside it.
- An irreversible step (delete account, losing unsent changes) uses `AlertDialog`, which can't be dismissed by clicking outside.
