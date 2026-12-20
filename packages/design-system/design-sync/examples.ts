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

// The Table examples' columns: Name, then Age (a number, so right-aligned in
// tabular figures), then Positions.
const TABLE_HEADER: Node = {
  c: 'TableHeader',
  children: [
    {
      c: 'TableRow',
      children: [
        { c: 'TableHead', children: 'Name' },
        { c: 'TableHead', props: { class: 'text-right' }, children: 'Age' },
        { c: 'TableHead', children: 'Positions' },
      ],
    },
  ],
}
const tableRow = ([name, age, positions]: string[], props?: Record<string, unknown>): Node => ({
  c: 'TableRow',
  props,
  children: [
    { c: 'TableCell', props: { class: 'font-semibold' }, children: name },
    { c: 'TableCell', props: { class: 'text-right tabular-nums' }, children: age },
    { c: 'TableCell', children: positions },
  ],
})
const tableBand = (label: string, rows: string[][]): Node => ({
  c: 'TableBody',
  children: [
    {
      c: 'TableRow',
      props: { class: 'hover:bg-transparent' },
      children: [
        {
          c: 'TableHead',
          props: { scope: 'rowgroup', colspan: 3, class: 'pt-3.5 pb-1.5 text-xs text-foreground' },
          children: [
            { tag: 'span', class: 'font-semibold', children: label },
            {
              tag: 'span',
              class: 'ml-2 font-normal text-muted-foreground tabular-nums',
              children: String(rows.length),
            },
          ],
        },
      ],
    },
    ...rows.map((r) => tableRow(r)),
  ],
})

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
        name: 'Wrapping',
        nodes: [
          {
            tag: 'div',
            class: 'max-w-64',
            children: [
              {
                c: 'Button',
                props: { variant: 'outline', wrap: true },
                children: 'A label long enough to wrap onto a second line, such as a finding.',
              },
            ],
          },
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
    summary:
      'A two-state button; a pressed toggle fills with selected, and `check` adds the check icon.',
    stories: [
      {
        name: 'States',
        nodes: [
          row(
            { c: 'Toggle', props: { variant: 'outline' }, children: 'Show youth' },
            { c: 'Toggle', props: { variant: 'outline', pressed: true }, children: 'Show loans' },
            {
              c: 'Toggle',
              props: { variant: 'outline', pressed: true, check: true },
              children: 'On the sell list',
            },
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
  Tabs: {
    group: 'Actions',
    height: 160,
    summary:
      'Views over one region. One Tab stop on the selected tab; arrow keys move along the row; Enter or Space opens.',
    stories: [
      {
        name: 'Formations',
        nodes: [
          {
            c: 'Tabs',
            props: { value: '442', activationMode: 'manual' },
            children: [
              {
                c: 'TabsList',
                props: { 'aria-label': 'Formations' },
                children: [
                  { c: 'TabsTrigger', props: { value: '442' }, children: '4-4-2' },
                  { c: 'TabsTrigger', props: { value: '4231' }, children: '4-2-3-1' },
                  { c: 'TabsTrigger', props: { value: '433', disabled: true }, children: '4-3-3' },
                  {
                    c: 'TabsTrigger',
                    props: { value: 'new', 'aria-label': 'Add a formation' },
                    children: '+',
                  },
                ],
              },
              { c: 'TabsContent', props: { value: '442' }, children: '11 positions · 2 deep.' },
              { c: 'TabsContent', props: { value: '4231' }, children: '11 positions · 2 deep.' },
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
  SettingsSection: {
    group: 'Layout',
    height: 260,
    summary:
      'A settings section: its title and what it governs in a narrow column, its controls beside them.',
    stories: [
      {
        name: 'Two sections',
        nodes: [
          {
            c: 'SettingsSection',
            props: {
              id: 'example-save',
              title: 'Save',
              description: 'Applies to every club and season in this save.',
            },
            children: [
              {
                c: 'Select',
                props: {
                  id: 'example-game',
                  label: 'Game',
                  options: [{ key: 'FM26', label: 'FM26' }],
                  value: 'FM26',
                  required: true,
                },
              },
            ],
          },
          {
            c: 'SettingsSection',
            props: {
              id: 'example-limits',
              title: 'Registration limits',
              description: 'Blank means no limit.',
            },
            children: [
              {
                c: 'LimitField',
                props: {
                  id: 'example-max',
                  label: 'Squad maximum',
                  value: 25,
                  count: '24 counted · ok',
                  status: 'ok',
                },
              },
            ],
          },
        ],
      },
    ],
  },
  SettingsScreen: {
    group: 'Patterns',
    height: 720,
    summary:
      'A settings screen: SettingsSection rows on one sheet, with limits, toggles and a roster answered in place.',
    stories: [
      {
        name: 'Season settings',
        nodes: [
          {
            c: 'SettingsSection',
            props: {
              id: 'pattern-save',
              title: 'Save',
              description: 'Applies to every club and season in this save.',
            },
            children: [
              {
                c: 'Select',
                props: {
                  id: 'pattern-save-type',
                  label: 'Save type',
                  options: [
                    { key: 'single_club', label: 'Single club' },
                    { key: 'journeyman', label: 'Journeyman' },
                  ],
                  value: 'single_club',
                  required: true,
                },
              },
            ],
          },
          {
            c: 'SettingsSection',
            props: {
              id: 'pattern-limits',
              level: 3,
              title: 'Registration limits',
              description:
                'Blank means no limit. Squad, foreign and homegrown count the registered squad; the loan caps count everyone.',
            },
            children: [
              stack(
                {
                  c: 'LimitField',
                  props: {
                    id: 'pattern-squad',
                    label: 'Squad maximum',
                    value: 25,
                    count: '24 counted · ok',
                    status: 'ok',
                  },
                },
                {
                  c: 'LimitField',
                  props: {
                    id: 'pattern-foreign',
                    label: 'Foreign players',
                    value: 6,
                    count: '5 + 2? counted · maybe',
                    status: 'maybe',
                  },
                },
                {
                  c: 'LimitField',
                  props: {
                    id: 'pattern-hg',
                    label: 'Homegrown at club',
                    value: 4,
                    count: '3 qualify · under',
                    status: 'under',
                  },
                },
              ),
            ],
          },
          {
            c: 'SettingsSection',
            props: {
              id: 'pattern-who',
              level: 3,
              title: 'Who counts',
              description: 'Untick a group to leave it out of the registered squad.',
            },
            children: [
              stack(
                row(
                  { c: 'Checkbox', props: { id: 'pattern-u21', checked: true } },
                  { c: 'Label', props: { for: 'pattern-u21' }, children: 'Under-21s count' },
                ),
                {
                  tag: 'div',
                  class: 'flex flex-col gap-1',
                  children: [
                    row(
                      { c: 'Checkbox', props: { id: 'pattern-u18' } },
                      { c: 'Label', props: { for: 'pattern-u18' }, children: 'Under-18s count' },
                    ),
                    {
                      tag: 'p',
                      class: 'text-sm text-muted-foreground',
                      children: 'exempts 2: Liam Croft, Theo Blake',
                    },
                  ],
                },
              ),
            ],
          },
          {
            c: 'SettingsSection',
            props: {
              id: 'pattern-squad-list',
              level: 3,
              title: 'Registered squad',
              description: 'Who the limits count, with unknown foreign status answered in place.',
            },
            children: [
              {
                tag: 'div',
                class: 'flex flex-col',
                children: [
                  {
                    tag: 'div',
                    class:
                      'flex items-center justify-between gap-3 border-b border-border py-2 text-sm',
                    children: [{ tag: 'span', children: 'Marcus Hale' }],
                  },
                  {
                    tag: 'div',
                    class:
                      'flex items-center justify-between gap-3 border-b border-border py-2 text-sm',
                    children: [
                      { tag: 'span', children: 'Martin Ødegaard' },
                      {
                        c: 'RadioGroup',
                        props: {
                          value: 'unknown',
                          orientation: 'horizontal',
                          'aria-label': 'Martin Ødegaard counts as foreign',
                          class: 'flex w-auto items-center gap-3',
                        },
                        children: [
                          row(
                            { c: 'RadioGroupItem', props: { value: 'yes', id: 'pattern-f-yes' } },
                            { c: 'Label', props: { for: 'pattern-f-yes' }, children: 'Yes' },
                          ),
                          row(
                            { c: 'RadioGroupItem', props: { value: 'no', id: 'pattern-f-no' } },
                            { c: 'Label', props: { for: 'pattern-f-no' }, children: 'No' },
                          ),
                          row(
                            {
                              c: 'RadioGroupItem',
                              props: { value: 'unknown', id: 'pattern-f-unknown' },
                            },
                            {
                              c: 'Label',
                              props: { for: 'pattern-f-unknown' },
                              children: 'Unknown',
                            },
                          ),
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
    ],
  },
  LimitField: {
    group: 'Status',
    height: 220,
    summary:
      'A registration limit: a whole-number input and the live count beside it, marked ✓, ? or ✕.',
    stories: [
      {
        name: 'Statuses',
        nodes: [
          stack(
            {
              c: 'LimitField',
              props: {
                id: 'example-squad',
                label: 'Squad maximum',
                value: 25,
                count: '24 counted · ok',
                status: 'ok',
              },
            },
            {
              c: 'LimitField',
              props: {
                id: 'example-foreign',
                label: 'Foreign players',
                value: 6,
                count: '5 + 2? counted · maybe',
                status: 'maybe',
              },
            },
            {
              c: 'LimitField',
              props: {
                id: 'example-hg',
                label: 'Homegrown at club',
                value: 4,
                count: '3 qualify · under',
                status: 'under',
              },
            },
            {
              c: 'LimitField',
              props: {
                id: 'example-loan',
                label: 'Loaned in',
                value: null,
                count: '1 counted',
                status: 'unset',
              },
            },
          ),
        ],
      },
    ],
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
  ChoiceCardField: {
    group: 'Forms',
    height: 180,
    summary:
      'Choice Cards: a legend over one radio per choice, each a card with its title and a hint; the picked card fills.',
    stories: [
      {
        name: 'Two choices',
        nodes: [
          {
            c: 'ChoiceCardField',
            props: {
              legend: 'Save type',
              name: 'example-save-type',
              id: 'example-save-type',
              value: 'single_club',
              choices: [
                {
                  key: 'single_club',
                  label: 'Single club',
                  hint: 'One club, season after season.',
                },
                {
                  key: 'journeyman',
                  label: 'Journeyman',
                  hint: 'Several clubs, one after another.',
                },
              ],
            },
          },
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
  InputGroup: {
    group: 'Forms',
    height: 200,
    summary:
      'The Input with a text addon inside its box, such as a money field’s £ or p/w. The addon is no part of the value or the field’s name.',
    stories: [
      {
        name: 'States',
        nodes: [
          stack(
            {
              c: 'InputGroup',
              children: [
                { c: 'InputGroupInput', props: { 'aria-label': 'Wage', value: '18500' } },
                { c: 'InputGroupAddon', children: [{ c: 'InputGroupText', children: '£' }] },
                {
                  c: 'InputGroupAddon',
                  props: { align: 'inline-end' },
                  children: [{ c: 'InputGroupText', children: 'p/w' }],
                },
              ],
            },
            {
              c: 'InputGroup',
              children: [
                { c: 'InputGroupInput', props: { 'aria-label': 'Wage budget', value: '85000' } },
                { c: 'InputGroupAddon', children: [{ c: 'InputGroupText', children: '£' }] },
              ],
            },
            {
              c: 'InputGroup',
              children: [
                {
                  c: 'InputGroupInput',
                  props: { 'aria-label': 'Wage', value: '-400', 'aria-invalid': true },
                },
                { c: 'InputGroupAddon', children: [{ c: 'InputGroupText', children: '£' }] },
              ],
            },
            {
              c: 'InputGroup',
              children: [
                {
                  c: 'InputGroupInput',
                  props: { 'aria-label': 'Wage', value: '18500', disabled: true },
                },
                { c: 'InputGroupAddon', children: [{ c: 'InputGroupText', children: '£' }] },
              ],
            },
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
  Switch: {
    group: 'Forms',
    height: 80,
    summary: 'An on/off switch (role="switch"), labelled by a Label beside it.',
    stories: [
      {
        name: 'States',
        nodes: [
          stack(
            row(
              { c: 'Switch', props: { id: 's1', checked: true } },
              { c: 'Label', props: { for: 's1' }, children: 'Youth scale' },
            ),
            row(
              { c: 'Switch', props: { id: 's2' } },
              { c: 'Label', props: { for: 's2' }, children: 'Youth scale' },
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
  Progress: {
    group: 'Status',
    height: 120,
    summary:
      'A bar showing a share (role="progressbar"): a 4px share of the bill, or the taller wage-budget meter.',
    stories: [
      {
        name: 'Share of the bill',
        nodes: [
          {
            tag: 'div',
            class: 'flex w-48 items-center gap-3 text-sm tabular-nums',
            children: [
              { c: 'Progress', props: { value: 18, 'aria-label': 'Share of the bill' } },
              '18%',
            ],
          },
        ],
      },
      {
        name: 'Wage-budget meter',
        nodes: [
          {
            tag: 'div',
            class: 'flex w-80 flex-col gap-3 text-sm',
            children: [
              { c: 'Progress', props: { value: 89, size: 'lg', 'aria-label': 'Wage budget used' } },
              '89% of the wage budget used',
              {
                c: 'Progress',
                props: {
                  value: 105,
                  size: 'lg',
                  tone: 'destructive',
                  'aria-label': 'Wage budget used',
                  'aria-valuetext': '105%',
                },
              },
              {
                tag: 'span',
                class: 'text-destructive',
                children: 'Over budget · 105% of the wage budget used',
              },
            ],
          },
        ],
      },
    ],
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
  Table: {
    group: 'Layout',
    height: 300,
    summary: 'Rows of data under column headings, with an optional caption.',
    stories: [
      {
        name: 'Default',
        nodes: [
          {
            c: 'Table',
            children: [
              { c: 'TableCaption', children: 'Goalkeepers in the 2025/26 squad.' },
              TABLE_HEADER,
              {
                c: 'TableBody',
                children: [
                  tableRow(['Tom Ashworth', '29', 'GK']),
                  tableRow(['Sean Doyle', '24', 'GK'], { 'data-state': 'selected' }),
                  tableRow(['Jamie Moss', '17', 'GK']),
                ],
              },
            ],
          },
        ],
      },
      {
        // As Squad draws it: one tbody per band, headed by a rowgroup row.
        name: 'Grouped by band',
        nodes: [
          {
            c: 'Table',
            children: [
              TABLE_HEADER,
              tableBand('Goalkeepers', [
                ['Tom Ashworth', '29', 'GK'],
                ['Jamie Moss', '17', 'GK'],
              ]),
              tableBand('Defenders', [
                ['Liam Croft', '27', 'D C, DM'],
                ['Theo Blake', '31', 'D/WB R'],
              ]),
            ],
          },
        ],
      },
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
  Flag: {
    group: 'Nations',
    height: 64,
    summary:
      'A nation’s flag, named by the nation; decorative beside its name. Pale flags cast shadow-flag in light.',
    stories: [
      {
        name: 'Pale flags',
        nodes: [
          row(
            { c: 'Flag', props: { code: 'GB-ENG' } },
            { c: 'Flag', props: { code: 'JP' } },
            { c: 'Flag', props: { code: 'FI' } },
            { c: 'Flag', props: { code: 'NL' } },
          ),
        ],
      },
    ],
  },
  Icon: {
    group: 'Status',
    height: 64,
    summary:
      'An icon from the design’s set, by its Figma name; decorative unless labelled, coloured by the text around it.',
    stories: [
      {
        name: 'Names',
        nodes: [
          row(
            ...[
              'check',
              'x',
              'circle-question-mark',
              'chevron-down',
              'arrow-right',
              'calendar',
              'sun',
              'moon',
              'monitor',
            ].map((name): Node => ({ c: 'Icon', props: { name } })),
          ),
        ],
      },
      {
        name: 'Sizes',
        nodes: [
          row(
            { c: 'Icon', props: { name: 'check', size: 'sm' } },
            { c: 'Icon', props: { name: 'check' } },
          ),
        ],
      },
      {
        name: 'Status markers',
        nodes: [
          row(
            { c: 'Icon', props: { name: 'check', size: 'sm', class: 'text-(--success)' } },
            { c: 'Icon', props: { name: 'circle-question-mark', size: 'sm' } },
            { c: 'Icon', props: { name: 'x', size: 'sm', class: 'text-destructive' } },
          ),
        ],
      },
    ],
  },
  Tag: {
    group: 'Status',
    height: 64,
    summary:
      'A registration tag beside a player’s name; its meaning is the name and tooltip, `tone` colours it by meaning, and dashed means unknown.',
    stories: [
      {
        name: 'Values',
        nodes: [
          row(
            { c: 'Tag', props: { text: 'U21·Yth', meaning: 'Exempt: under 21, youth contract' } },
            { c: 'Tag', props: { text: 'Out', meaning: 'Exempt: loaned out' } },
            { c: 'Tag', props: { text: 'F', meaning: 'Registered and counts as foreign' } },
            {
              c: 'Tag',
              props: { text: 'F?', meaning: 'Registered, and foreign status is unknown' },
            },
            { c: 'Tag', props: { text: 'age?', meaning: 'Counted because the age is unknown' } },
          ),
        ],
      },
      {
        name: 'Tones',
        nodes: [
          row(
            { c: 'Tag', props: { text: 'Injured', meaning: 'Injured', tone: 'error' } },
            { c: 'Tag', props: { text: 'On loan', meaning: 'On loan', tone: 'info' } },
            { c: 'Tag', props: { text: 'U21', meaning: 'Exempt: under 21', tone: 'success' } },
            { c: 'Tag', props: { text: 'F', meaning: 'Counts as foreign', tone: 'attention' } },
            { c: 'Tag', props: { text: 'F?', meaning: 'Foreign status unknown' } },
          ),
        ],
      },
    ],
  },
  FilterChip: {
    group: 'Status',
    height: 64,
    summary: 'An active filter above a list: its label and a × that removes it.',
    stories: [
      {
        name: 'Values',
        nodes: [
          row(
            { c: 'FilterChip', props: { label: 'Registration: Foreign' } },
            { c: 'FilterChip', props: { label: 'Current ability: 2.5 FT or more' } },
          ),
        ],
      },
    ],
  },
  RegistrationRow: {
    group: 'Status',
    height: 120,
    summary:
      'The registration row under the header: one card per limit, and Review registration, its only control, on Squad.',
    stories: [
      {
        name: 'Statuses',
        nodes: [
          {
            c: 'RegistrationRow',
            props: { settingsHref: '#season-settings' },
            children: [
              { c: 'RegistrationLimit', props: { name: 'Squad', count: 24 } },
              {
                c: 'RegistrationLimit',
                props: {
                  name: 'Foreign',
                  count: 10,
                  limit: 17,
                  status: 'ok',
                  hint: '7 places free',
                },
              },
              {
                c: 'RegistrationLimit',
                props: {
                  name: 'HG club',
                  count: 3,
                  limit: 4,
                  minimum: true,
                  status: 'broken',
                  hint: '1 short',
                },
              },
              {
                c: 'RegistrationLimit',
                props: {
                  name: 'HG nation',
                  count: 3,
                  unknown: 1,
                  limit: 4,
                  minimum: true,
                  status: 'maybe',
                  hint: '1 unknown',
                },
              },
            ],
          },
        ],
      },
    ],
  },
  ShellHeader: {
    group: 'Layout',
    height: 120,
    summary:
      'The navy shell header: the club and season, the screens, then the save status, season actions, theme, save menu and account. On a phone the screens take a row of their own.',
    stories: [
      {
        name: 'Single club',
        nodes: [
          {
            c: 'ShellHeader',
            children: [
              { c: 'ShellHeaderContext', props: { club: 'Club A', season: '2025/26' } },
              {
                c: 'ShellHeaderNav',
                props: {
                  items: [
                    { label: 'Depth chart', href: '#chart', current: true },
                    { label: 'Squad', href: '#squad' },
                    { label: 'Statistics', href: '#statistics' },
                    { label: 'Transfers', href: '#transfers' },
                    { label: 'Budget', href: '#budget' },
                  ],
                },
              },
              {
                c: 'ShellHeaderEnd',
                children: [
                  {
                    c: 'Button',
                    props: { variant: 'outline', size: 'sm' },
                    children: 'Advance Season',
                  },
                  { c: 'ThemeSwitch' },
                  {
                    c: 'Button',
                    props: { variant: 'outline', size: 'sm' },
                    children: 'Save menu ▾',
                  },
                  { c: 'ShellHeaderAccount', props: { initials: 'BB' } },
                ],
              },
            ],
          },
        ],
      },
      {
        name: 'Journeyman with undo',
        nodes: [
          {
            c: 'ShellHeader',
            children: [
              {
                c: 'ShellHeaderContext',
                props: { club: 'Club B', season: '2026/27' },
                children: [{ c: 'ShellHeaderClubButton' }],
              },
              {
                c: 'ShellHeaderNav',
                props: {
                  items: [
                    { label: 'Depth chart', href: '#chart', current: true },
                    { label: 'Squad', href: '#squad' },
                    { label: 'Statistics', href: '#statistics' },
                    { label: 'Transfers', href: '#transfers' },
                    { label: 'Budget', href: '#budget' },
                  ],
                },
              },
              {
                c: 'ShellHeaderEnd',
                children: [
                  {
                    c: 'Button',
                    props: { variant: 'outline', size: 'sm' },
                    children: 'Advance Season',
                  },
                  {
                    c: 'Button',
                    props: { variant: 'outline', size: 'sm' },
                    children: 'Undo Advance Season: 2025/26',
                  },
                  { c: 'ThemeSwitch' },
                  {
                    c: 'Button',
                    props: { variant: 'outline', size: 'sm' },
                    children: 'Save menu ▾',
                  },
                  { c: 'ShellHeaderAccount', props: { initials: 'BB' } },
                ],
              },
            ],
          },
        ],
      },
      {
        name: 'Past club',
        nodes: [
          {
            c: 'ShellHeader',
            children: [
              {
                c: 'ShellHeaderContext',
                props: {
                  club: 'Club A',
                  season: '2025/26',
                  banner: 'You left Club A on 30/6/2026.',
                },
              },
              {
                c: 'ShellHeaderNav',
                props: { items: [{ label: 'Depth chart', href: '#chart', current: true }] },
              },
              { c: 'ShellHeaderEnd', children: [{ c: 'ThemeSwitch' }] },
            ],
          },
        ],
      },
    ],
  },
  DepthBadge: {
    group: 'Pitch',
    height: 64,
    summary:
      'A position’s status pill: its available cover, or the worst finding’s symbol (0 critical, ! warning, i note).',
    stories: [
      {
        name: 'States',
        nodes: [
          row(
            { c: 'DepthBadge', props: { cover: 2, label: '2 deep, no issues' } },
            {
              c: 'DepthBadge',
              props: { severity: 'critical', label: 'Critical: nobody available at GK' },
            },
            {
              c: 'DepthBadge',
              props: { severity: 'warning', label: 'Warning: nobody covers Rhys Fenwick' },
            },
            {
              c: 'DepthBadge',
              props: {
                severity: 'note',
                label: 'Note: the backup is youth-scaled, not comparable with Marcus Hale',
              },
            },
          ),
        ],
      },
    ],
  },
  SlotChip: {
    group: 'Pitch',
    height: 64,
    summary: 'A formation position’s code, as FM spells it, in its line’s band colour.',
    stories: [
      {
        name: 'Bands',
        nodes: [
          row(
            { c: 'SlotChip', props: { code: 'GK', band: 'keeper' } },
            { c: 'SlotChip', props: { code: 'DL', band: 'defence' } },
            { c: 'SlotChip', props: { code: 'MCR', band: 'midfield' } },
            { c: 'SlotChip', props: { code: 'ST', band: 'attack' } },
          ),
        ],
      },
    ],
  },
  PositionCard: {
    group: 'Pitch',
    height: 180,
    summary:
      'One formation position on the pitch: the slot, its roles from 1200px, its depth badge, the first choice with flag and tags, and their CA and PA.',
    stories: [
      {
        name: 'States',
        nodes: [
          row(
            {
              c: 'PositionCard',
              props: {
                code: 'DL',
                band: 'defence',
                severity: 'warning',
                badgeLabel: '1 warning: nobody covers Rhys Fenwick',
                roles: [
                  { short: 'IFB', name: 'Inside Full-Back' },
                  { short: 'PFB', name: 'Pressing Full-Back' },
                ],
                player: {
                  name: 'Rhys Fenwick',
                  nation: 'GB-WLS',
                  tags: [{ text: 'U21·Yth', meaning: 'Exempt: under 21, youth contract' }],
                  currentAbility: { kind: 'current_ability', stars: 3, scale: 'youth' },
                  potential: { kind: 'potential_ability', floor: 3, ceiling: 4.5 },
                },
              },
            },
            {
              c: 'PositionCard',
              props: {
                code: 'ST',
                band: 'attack',
                cover: 2,
                selected: true,
                badgeLabel: '2 deep, no issues',
                player: {
                  name: 'Marcus Hale',
                  nation: 'GB-ENG',
                  tags: [{ text: 'F?', meaning: 'Registered, and foreign status is unknown' }],
                  currentAbility: { kind: 'current_ability', stars: 4, scale: 'first_team' },
                  potential: { kind: 'potential_ability', floor: 4, ceiling: 4 },
                },
              },
            },
            {
              c: 'PositionCard',
              props: {
                code: 'GK',
                band: 'keeper',
                severity: 'critical',
                badgeLabel: 'Critical: nobody available at GK',
              },
            },
          ),
        ],
      },
    ],
  },
  Finding: {
    group: 'Pitch',
    height: 160,
    summary:
      'One depth-risk finding: a wrapping outline button with its badge, the position and one sentence. Selects the position.',
    stories: [
      {
        name: 'Severities',
        nodes: [
          stack(
            {
              c: 'Finding',
              props: { severity: 'critical', position: 'GK', text: 'Nobody available at GK.' },
            },
            {
              c: 'Finding',
              props: {
                severity: 'warning',
                position: 'DL',
                text: 'No #2: nobody covers Rhys Fenwick.',
              },
            },
            {
              c: 'Finding',
              props: {
                severity: 'note',
                position: 'ST',
                text: 'The backup is youth-scaled, not comparable with Marcus Hale.',
              },
            },
          ),
        ],
      },
    ],
  },
  Pitch: {
    group: 'Pitch',
    height: 560,
    summary:
      'The depth chart’s pitch: striped grass and markings, with one PitchLine per line of position cards, attack at the top.',
    stories: [
      {
        name: 'Lines',
        nodes: [
          {
            c: 'Pitch',
            props: { 'aria-label': 'Depth chart' },
            children: [
              {
                c: 'PitchLine',
                children: [
                  {
                    c: 'PositionCard',
                    props: {
                      code: 'ST',
                      band: 'attack',
                      cover: 1,
                      badgeLabel: '1 deep',
                      style: 'grid-column: 7 / span 3',
                    },
                  },
                ],
              },
              {
                c: 'PitchLine',
                // Each in its column of five (three tracks each); the centre column is the gap.
                children: ['ML', 'MCL', 'MCR', 'MR'].map((code, i) => ({
                  c: 'PositionCard',
                  props: {
                    code,
                    band: 'midfield',
                    cover: 2,
                    badgeLabel: '2 deep',
                    style: `grid-column: ${[1, 4, 10, 13][i]} / span 3`,
                  },
                })),
              },
              {
                c: 'PitchLine',
                // Each in its column of five (three tracks each); the centre column is the gap.
                children: ['DL', 'DCL', 'DCR', 'DR'].map((code, i) => ({
                  c: 'PositionCard',
                  props: {
                    code,
                    band: 'defence',
                    cover: 2,
                    badgeLabel: '2 deep',
                    style: `grid-column: ${[1, 4, 10, 13][i]} / span 3`,
                  },
                })),
              },
              {
                c: 'PitchLine',
                children: [
                  {
                    c: 'PositionCard',
                    props: {
                      code: 'GK',
                      band: 'keeper',
                      severity: 'critical',
                      badgeLabel: 'Critical: nobody available at GK',
                      style: 'grid-column: 7 / span 3',
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
}
