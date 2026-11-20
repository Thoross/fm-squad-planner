// Every component the mirror shows, and its examples, written once.
//
// `npm run stories` turns these into Storybook stories that render the
// components directly in Svelte (stories/*.stories.ts). `npm run mirror` turns
// the same examples into the preview cards, which render through the mirror
// bundle. `npm run mirror:check` screenshots both, so a difference between
// the two is the mirror's fault, not the example's.
//
// A node is text, a plain element ({ tag, class, children }), or a component
// from src/lib/index.ts ({ c, props, children }). Props must be JSON: a page in
// Claude Design passes them as a data-props attribute.

export type Node =
  | string
  | { tag: string; class?: string; children?: Node[] | string }
  | { c: string; props?: Record<string, unknown>; children?: Node[] | string }

export interface Story {
  name: string
  nodes: Node[]
}

export interface Example {
  /** The card's group in the design system page. */
  group: string
  /** The card's height in pixels. */
  height: number
  /** One sentence: what it is. The component's README opens with it. */
  summary: string
  stories: Story[]
}

const row = (...children: Node[]): Node => ({
  tag: 'div',
  class: 'flex flex-wrap items-center gap-2',
  children,
})
const stack = (...children: Node[]): Node => ({
  tag: 'div',
  class: 'flex flex-col gap-3',
  children,
})

// A trigger is its own button, so it can't hold a Button. It takes the
// outline button's look instead.
const TRIGGER =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-sm font-medium hover:bg-muted'

const PLAYERS = [
  { key: 'p1', label: 'Liam Croft', detail: 'DC, DM' },
  { key: 'p2', label: 'Marcus Hale', detail: 'ST' },
  { key: 'p3', label: 'Martin Ødegaard', detail: 'AMC' },
  { key: 'p4', label: 'Callum Shaw', detail: 'GK' },
]

export const examples: Record<string, Example> = {
  Button: {
    group: 'Actions',
    height: 96,
    summary:
      'A shadcn-svelte button in six variants and four sizes; renders a link when given href.',
    stories: [
      {
        name: 'Variants',
        nodes: [
          row(
            { c: 'Button', children: 'Save player' },
            { c: 'Button', props: { variant: 'outline' }, children: 'Cancel' },
            { c: 'Button', props: { variant: 'secondary' }, children: 'Change shape…' },
            { c: 'Button', props: { variant: 'ghost' }, children: 'Skip' },
            { c: 'Button', props: { variant: 'destructive' }, children: 'Delete account' },
            { c: 'Button', props: { variant: 'link' }, children: 'View squad' },
          ),
        ],
      },
      {
        name: 'Sizes',
        nodes: [
          row(
            { c: 'Button', props: { size: 'xs' }, children: 'Retry' },
            { c: 'Button', props: { size: 'sm' }, children: 'Add a ceiling' },
            { c: 'Button', children: 'Advance Season' },
            { c: 'Button', props: { size: 'lg' }, children: 'Commit import' },
            { c: 'Button', props: { disabled: true }, children: 'Deleting…' },
          ),
        ],
      },
    ],
  },
  Toggle: {
    group: 'Actions',
    height: 64,
    summary: 'A two-state button; a pressed toggle fills with selected.',
    stories: [
      {
        name: 'States',
        nodes: [
          row(
            { c: 'Toggle', props: { variant: 'outline' }, children: 'Show youth' },
            { c: 'Toggle', props: { variant: 'outline', pressed: true }, children: 'Show loans' },
          ),
        ],
      },
    ],
  },
  ToggleGroup: {
    group: 'Actions',
    height: 64,
    summary: 'A row of toggles where one (or several) is on.',
    stories: [
      {
        name: 'Single',
        nodes: [
          {
            c: 'ToggleGroup',
            props: { type: 'single', value: 'depth', variant: 'outline' },
            children: [
              { c: 'ToggleGroupItem', props: { value: 'list' }, children: 'List' },
              { c: 'ToggleGroupItem', props: { value: 'depth' }, children: 'Depth chart' },
              { c: 'ToggleGroupItem', props: { value: 'field' }, children: 'Field' },
            ],
          },
        ],
      },
    ],
  },
  ThemeSwitch: {
    group: 'Actions',
    height: 64,
    summary: 'The header button that cycles the theme: system, light, dark.',
    stories: [{ name: 'Default', nodes: [{ c: 'ThemeSwitch' }] }],
  },
  DropdownMenu: {
    group: 'Actions',
    height: 220,
    summary: 'A menu of actions opened from a trigger button.',
    stories: [
      {
        name: 'Open',
        nodes: [
          row({
            c: 'DropdownMenu',
            props: { open: true },
            children: [
              {
                c: 'DropdownMenuTrigger',
                props: { class: TRIGGER },
                children: 'Save ▾',
              },
              {
                c: 'DropdownMenuContent',
                props: { align: 'start' },
                children: [
                  { c: 'DropdownMenuLabel', children: 'This save' },
                  { c: 'DropdownMenuItem', children: 'Download…' },
                  { c: 'DropdownMenuItem', children: 'Upload to your account' },
                  { c: 'DropdownMenuSeparator' },
                  {
                    c: 'DropdownMenuItem',
                    props: { variant: 'destructive' },
                    children: 'Delete save…',
                  },
                ],
              },
            ],
          }),
        ],
      },
    ],
  },
  Input: {
    group: 'Forms',
    height: 72,
    summary: 'A single-line text input.',
    stories: [
      {
        name: 'States',
        nodes: [
          stack(
            { c: 'Input', props: { placeholder: 'Player name' } },
            { c: 'Input', props: { value: 'Liam Croft', 'aria-invalid': true } },
          ),
        ],
      },
    ],
  },
  Textarea: {
    group: 'Forms',
    height: 96,
    summary: 'A multi-line text input.',
    stories: [
      {
        name: 'Default',
        nodes: [{ c: 'Textarea', props: { placeholder: 'Notes on this player' } }],
      },
    ],
  },
  Checkbox: {
    group: 'Forms',
    height: 80,
    summary: 'A checkbox (role="checkbox"), labelled by a Label beside it.',
    stories: [
      {
        name: 'States',
        nodes: [
          stack(
            row(
              { c: 'Checkbox', props: { id: 'c1', checked: true } },
              { c: 'Label', props: { for: 'c1' }, children: 'Count loaned-out players' },
            ),
            row(
              { c: 'Checkbox', props: { id: 'c2' } },
              { c: 'Label', props: { for: 'c2' }, children: 'Count youth players' },
            ),
          ),
        ],
      },
    ],
  },
  RadioGroup: {
    group: 'Forms',
    height: 110,
    summary: 'One choice from a short list, as role="radio" buttons.',
    stories: [
      {
        name: 'Default',
        nodes: [
          {
            c: 'RadioGroup',
            props: { value: 'first_team' },
            children: [
              row(
                { c: 'RadioGroupItem', props: { value: 'first_team', id: 'r1' } },
                { c: 'Label', props: { for: 'r1' }, children: 'First team' },
              ),
              row(
                { c: 'RadioGroupItem', props: { value: 'youth', id: 'r2' } },
                { c: 'Label', props: { for: 'r2' }, children: 'Youth' },
              ),
            ],
          },
        ],
      },
    ],
  },
  Field: {
    group: 'Forms',
    height: 150,
    summary: 'A form field: label, control, and a description or error below.',
    stories: [
      {
        name: 'With error',
        nodes: [
          {
            c: 'FieldGroup',
            children: [
              {
                c: 'Field',
                children: [
                  { c: 'FieldLabel', props: { for: 'f1' }, children: 'Name' },
                  { c: 'Input', props: { id: 'f1', value: 'Liam Croft' } },
                  { c: 'FieldDescription', children: 'As FM spells it.' },
                ],
              },
              {
                c: 'Field',
                props: { 'data-invalid': true },
                children: [
                  { c: 'FieldLabel', props: { for: 'f2' }, children: 'Wage' },
                  { c: 'Input', props: { id: 'f2', value: '-400', 'aria-invalid': true } },
                  { c: 'FieldError', children: 'A wage can’t be negative.' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  Select: {
    group: 'Forms',
    height: 96,
    summary:
      'The one select (ADR 0005): a hand-rolled ARIA combobox for players, positions, roles, nations and every enum. Tab commits.',
    stories: [
      {
        name: 'Default',
        nodes: [
          { c: 'Select', props: { id: 's1', label: 'Player', options: PLAYERS, value: 'p1' } },
        ],
      },
    ],
  },
  NationSelect: {
    group: 'Forms',
    height: 96,
    summary: 'The one select over every nation, each with its flag.',
    stories: [
      {
        name: 'Default',
        nodes: [{ c: 'NationSelect', props: { id: 'n1', label: 'Nation', value: 'GB-ENG' } }],
      },
    ],
  },
  DatePicker: {
    group: 'Forms',
    height: 72,
    summary: 'A date over an ISO string, picked from a calendar in a popover.',
    stories: [
      { name: 'Set', nodes: [{ c: 'DatePicker', props: { id: 'd1', value: '2027-05-31' } }] },
      { name: 'Empty', nodes: [{ c: 'DatePicker', props: { id: 'd2', value: null } }] },
    ],
  },
  Dialog: {
    group: 'Overlays',
    height: 260,
    summary: 'A modal for one decision, with a title, a description and its actions.',
    stories: [
      {
        name: 'Open',
        nodes: [
          {
            c: 'Dialog',
            props: { open: true },
            children: [
              {
                c: 'DialogContent',
                children: [
                  {
                    c: 'DialogHeader',
                    children: [
                      { c: 'DialogTitle', children: 'Add player' },
                      {
                        c: 'DialogDescription',
                        children: 'They join the squad in the active season.',
                      },
                    ],
                  },
                  { c: 'Input', props: { placeholder: 'Player name' } },
                  {
                    c: 'DialogFooter',
                    children: [
                      { c: 'Button', props: { variant: 'outline' }, children: 'Cancel' },
                      { c: 'Button', children: 'Save player' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  AlertDialog: {
    group: 'Overlays',
    height: 240,
    summary:
      'A modal that confirms an irreversible step and can’t be dismissed by clicking outside.',
    stories: [
      {
        name: 'Open',
        nodes: [
          {
            c: 'AlertDialog',
            props: { open: true },
            children: [
              {
                c: 'AlertDialogContent',
                children: [
                  {
                    c: 'AlertDialogHeader',
                    children: [
                      { c: 'AlertDialogTitle', children: 'Delete account?' },
                      {
                        c: 'AlertDialogDescription',
                        children:
                          'Your saves are deleted with it. Download them first if you want to keep them.',
                      },
                    ],
                  },
                  {
                    c: 'AlertDialogFooter',
                    children: [
                      { c: 'AlertDialogCancel', children: 'Cancel' },
                      {
                        c: 'AlertDialogAction',
                        props: { variant: 'destructive' },
                        children: 'Delete account',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  Popover: {
    group: 'Overlays',
    height: 200,
    summary: 'Floating content anchored to a trigger, closed by Escape or a click outside.',
    stories: [
      {
        name: 'Open',
        nodes: [
          row({
            c: 'Popover',
            props: { open: true },
            children: [
              {
                c: 'PopoverTrigger',
                props: { class: TRIGGER },
                children: 'Registration rules…',
              },
              {
                c: 'PopoverContent',
                props: { align: 'start' },
                children: [
                  {
                    c: 'PopoverHeader',
                    children: [
                      { c: 'PopoverTitle', children: 'Squad limit' },
                      { c: 'PopoverDescription', children: '25 players, 8 of them homegrown.' },
                    ],
                  },
                ],
              },
            ],
          }),
        ],
      },
    ],
  },
  Alert: {
    group: 'Status',
    height: 150,
    summary: 'A block that states something about the page: a fact, or a problem.',
    stories: [
      {
        name: 'Variants',
        nodes: [
          stack(
            {
              c: 'Alert',
              children: [
                { c: 'AlertTitle', children: 'This save exists only in this browser' },
                { c: 'AlertDescription', children: 'Sign in to keep it in your account.' },
              ],
            },
            {
              c: 'Alert',
              props: { variant: 'destructive' },
              children: [
                { c: 'AlertTitle', children: 'Couldn’t start the change' },
                { c: 'AlertDescription', children: 'You’re still signed in. Try again.' },
              ],
            },
          ),
        ],
      },
    ],
  },
  Empty: {
    group: 'Status',
    height: 200,
    summary: 'The empty state of a list or screen, with what to do next.',
    stories: [
      {
        name: 'Default',
        nodes: [
          {
            c: 'Empty',
            children: [
              {
                c: 'EmptyHeader',
                children: [
                  { c: 'EmptyTitle', children: 'No players yet' },
                  {
                    c: 'EmptyDescription',
                    children: 'Add your first player, or import a squad from FM.',
                  },
                ],
              },
              {
                c: 'EmptyContent',
                children: [
                  row(
                    { c: 'Button', children: 'Add player…' },
                    { c: 'Button', props: { variant: 'outline' }, children: 'Import…' },
                  ),
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  Spinner: {
    group: 'Status',
    height: 56,
    summary: 'A loading indicator, for work in progress that has no count.',
    stories: [{ name: 'Default', nodes: [row({ c: 'Spinner' }, 'Restoring your session…')] }],
  },
  Card: {
    group: 'Layout',
    height: 200,
    summary: 'A raised panel: header, content and footer.',
    stories: [
      {
        name: 'Default',
        nodes: [
          {
            c: 'Card',
            children: [
              {
                c: 'CardHeader',
                children: [
                  { c: 'CardTitle', children: 'Season 2027/28' },
                  { c: 'CardDescription', children: '24 of 25 squad places used.' },
                ],
              },
              { c: 'CardContent', children: 'Contracts expiring: Marcus Hale, Theo Blake.' },
              {
                c: 'CardFooter',
                children: [
                  { c: 'Button', props: { variant: 'outline' }, children: 'Advance Season' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  Accordion: {
    group: 'Layout',
    height: 160,
    summary: 'Sections that fold, one open at a time or several.',
    stories: [
      {
        name: 'Default',
        nodes: [
          {
            c: 'Accordion',
            props: { type: 'single', value: 'contract' },
            children: [
              {
                c: 'AccordionItem',
                props: { value: 'contract' },
                children: [
                  { c: 'AccordionTrigger', children: 'Contract & registration' },
                  { c: 'AccordionContent', children: 'Expires 31/5/2028 · Homegrown at club' },
                ],
              },
              {
                c: 'AccordionItem',
                props: { value: 'notes' },
                children: [
                  { c: 'AccordionTrigger', children: 'Notes' },
                  { c: 'AccordionContent', children: 'None.' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  Separator: {
    group: 'Layout',
    height: 72,
    summary: 'A hairline between groups of content.',
    stories: [
      { name: 'Default', nodes: [stack('Registered', { c: 'Separator' }, 'Not registered')] },
    ],
  },
  Stars: {
    group: 'Ratings',
    height: 110,
    summary: 'Star ratings drawn as Football Manager draws them: gold, grey and hollow.',
    stories: [
      {
        name: 'Ratings',
        nodes: [
          stack(
            {
              c: 'Stars',
              props: { rating: { kind: 'current_ability', stars: 3.5, scale: 'first_team' } },
            },
            {
              c: 'Stars',
              props: { rating: { kind: 'current_ability', stars: 2, scale: 'youth' } },
            },
            {
              c: 'Stars',
              props: { rating: { kind: 'potential_ability', floor: 2, ceiling: 4.5 }, size: 'lg' },
            },
          ),
        ],
      },
    ],
  },
  CurrentAbilityField: {
    group: 'Ratings',
    height: 120,
    summary: 'Current ability in half stars, with its first-team or youth scale.',
    stories: [
      {
        name: 'Default',
        nodes: [{ c: 'CurrentAbilityField', props: { stars: 3.5, scale: 'first_team' } }],
      },
    ],
  },
  PotentialField: {
    group: 'Ratings',
    height: 140,
    summary: 'Potential ability as a floor, or a floor and a ceiling.',
    stories: [
      { name: 'Range', nodes: [{ c: 'PotentialField', props: { floor: 3, ceiling: 4.5 } }] },
    ],
  },
  PositionsGrid: {
    group: 'Pitch',
    height: 300,
    summary:
      'The positions control (ADR 0015): FM’s slots laid out as its tactics screen, in one ARIA grid.',
    stories: [
      {
        name: 'Slot codes',
        nodes: [{ c: 'PositionsGrid', props: { label: 'Positions', value: ['DM', 'MC'] } }],
      },
      {
        name: 'Base positions',
        nodes: [
          {
            c: 'PositionsGrid',
            props: { label: 'Positions', value: ['DC'], variant: 'base-positions', compact: true },
          },
        ],
      },
    ],
  },
  Nation: {
    group: 'Nations',
    height: 64,
    summary: 'A nation’s flag and name, or its three-letter short form when dense.',
    stories: [
      {
        name: 'Default',
        nodes: [
          row(
            { c: 'Nation', props: { code: 'GB-ENG' } },
            { c: 'Nation', props: { code: 'NO' } },
            { c: 'Nation', props: { code: 'BR', dense: true } },
          ),
        ],
      },
    ],
  },
}
