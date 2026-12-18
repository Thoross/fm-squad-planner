- **default** (navy in light, cream in dark): at most one per view, for the thing the view is for: _Save player_, _Commit import_, _Create an account_.
- **outline**: every other action beside it, Cancel included.
- **secondary** and **ghost**: actions that open something, inside dense rows and toolbars: _Change shape…_, _+ Add a ceiling_.
- **destructive**: only the final, irreversible step: _Delete account_, _Download and delete_. Never for anything that can be undone.
- **link**: an action that reads as a link in running text.
- `size: "xs"` (24px) is for controls inside table rows; the default is 32px. Below 640px every size is at least 44px tall, and the icon sizes 44px wide.

The page provides the label. Labels are verbs in sentence case, except **Advance Season**, a named action. End a label with `…` when it opens a dialog or picker first. While a call is pending, the label says what is happening (`Deleting…`, `Downloading 2 of 3…`) and the button is `disabled`.

Don't put two default buttons side by side.
