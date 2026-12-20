// The design system's public surface: the shadcn-svelte primitives (ADR 0027
// in the client), the domain components, and the helpers they share. The
// stylesheet is `src/styles.css`, which imports the tokens.

export {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './components/ui/accordion/index.ts'
export {
  Alert,
  AlertDescription,
  AlertTitle,
  AlertAction,
  alertVariants,
} from './components/ui/alert/index.ts'
export {
  AlertDialog,
  AlertDialogTitle,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogPortal,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTrigger,
  AlertDialogOverlay,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogMedia,
} from './components/ui/alert-dialog/index.ts'
export { Button, buttonVariants } from './components/ui/button/index.ts'
export { Calendar } from './components/ui/calendar/index.ts'
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  CardAction,
} from './components/ui/card/index.ts'
export { Checkbox } from './components/ui/checkbox/index.ts'
export {
  Dialog,
  DialogTitle,
  DialogPortal,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
  DialogOverlay,
  DialogContent,
  DialogDescription,
  DialogClose,
} from './components/ui/dialog/index.ts'
export {
  DropdownMenu,
  DropdownMenuCheckboxGroup,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  DropdownMenuGroupHeading,
} from './components/ui/dropdown-menu/index.ts'
export {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from './components/ui/empty/index.ts'
export {
  Field,
  FieldSet,
  FieldLegend,
  FieldGroup,
  FieldContent,
  FieldLabel,
  FieldTitle,
  FieldDescription,
  FieldSeparator,
  FieldError,
} from './components/ui/field/index.ts'
export { Input } from './components/ui/input/index.ts'
export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from './components/ui/input-group/index.ts'
export { Label } from './components/ui/label/index.ts'
export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  PopoverClose,
  PopoverPortal,
} from './components/ui/popover/index.ts'
export { Progress } from './components/ui/progress/index.ts'
export { RadioGroup, RadioGroupItem } from './components/ui/radio-group/index.ts'
export { Separator } from './components/ui/separator/index.ts'
export { Spinner } from './components/ui/spinner/index.ts'
export { Switch } from './components/ui/switch/index.ts'
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table/index.ts'
export { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs/index.ts'
export { Textarea } from './components/ui/textarea/index.ts'
export { Toggle, toggleVariants } from './components/ui/toggle/index.ts'
export { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group/index.ts'

export { default as CurrentAbilityField } from './design-system/CurrentAbilityField.svelte'
export { default as DepthBadge } from './design-system/DepthBadge.svelte'
export type { DepthSeverity } from './design-system/DepthBadge.svelte'
export { default as FilterChip } from './design-system/FilterChip.svelte'
export { default as Finding } from './design-system/Finding.svelte'
export { default as Pitch } from './design-system/Pitch.svelte'
export { default as PitchLine } from './design-system/PitchLine.svelte'
export { default as PositionCard } from './design-system/PositionCard.svelte'
export type { PositionCardPlayer, PositionCardShow } from './design-system/PositionCard.svelte'
export { default as RegistrationLimit } from './design-system/RegistrationLimit.svelte'
export type { RegistrationStatus } from './design-system/RegistrationLimit.svelte'
export { default as RegistrationRow } from './design-system/RegistrationRow.svelte'
export { default as ShellHeader } from './design-system/ShellHeader.svelte'
export { default as ShellHeaderAccount } from './design-system/ShellHeaderAccount.svelte'
export { default as ShellHeaderClubButton } from './design-system/ShellHeaderClubButton.svelte'
export { default as ShellHeaderContext } from './design-system/ShellHeaderContext.svelte'
export { default as ShellHeaderEnd } from './design-system/ShellHeaderEnd.svelte'
export { default as ShellHeaderNav } from './design-system/ShellHeaderNav.svelte'
export { default as SlotChip } from './design-system/SlotChip.svelte'
export type { Band } from './design-system/SlotChip.svelte'
export { default as Tag } from './design-system/Tag.svelte'
export type { TagTone } from './design-system/Tag.svelte'
export { default as ChoiceCardField } from './design-system/ChoiceCardField.svelte'
export { default as DatePicker } from './design-system/DatePicker.svelte'
export { default as Icon } from './design-system/Icon.svelte'
export type { IconName, IconSize } from './design-system/Icon.svelte'
export { default as LimitField } from './design-system/LimitField.svelte'
export type { LimitStatus } from './design-system/LimitField.svelte'
export { default as SettingsSection } from './design-system/SettingsSection.svelte'
export { default as Flag } from './design-system/Flag.svelte'
export { default as Nation } from './design-system/Nation.svelte'
export { default as NationSelect } from './design-system/NationSelect.svelte'
export { default as PositionsGrid } from './design-system/PositionsGrid.svelte'
export { default as PotentialField } from './design-system/PotentialField.svelte'
export { default as Select } from './design-system/Select.svelte'
export { default as StarRow } from './design-system/StarRow.svelte'
export { default as StarSlider } from './design-system/StarSlider.svelte'
export { default as Stars } from './design-system/Stars.svelte'
export { default as ThemeSwitch } from './design-system/ThemeSwitch.svelte'

export { cn } from './utils.ts'
export type { SelectOption } from './design-system/select-filter.ts'
export type { ErrorState } from './design-system/error-state.ts'
export type { Rating } from './ratings/display.ts'

// Helpers the components share with the app: an app screen builds the options
// a Select shows, wires a field's error the way the fields do, and formats a
// rating the way Stars does, so each lives here once.
export { describedBy } from './design-system/error-state.ts'
export { submitOnEnter } from './design-system/submit-on-enter.ts'
export * from './values.ts'
