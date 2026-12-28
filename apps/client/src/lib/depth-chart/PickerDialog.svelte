<!-- The depth chart's picker, *Place <name> at…* (ADR 0007 §1): ADR 0005's one
     select in a modal that opens with its list already open. Esc on the closed
     select closes the modal, and focus goes back to the squad row that opened
     it. -->
<script lang="ts">
  import { tick } from 'svelte'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import { Select, type SelectOption } from '@thoross/fm-squad-planner-design-system'

  let {
    open = $bindable(false),
    title,
    label,
    options,
    onpick,
    returnFocus,
  }: {
    open?: boolean
    /** `Place Kai Havertz at…`. */
    title: string
    /** The select's label, for screen readers. */
    label: string
    options: readonly SelectOption[]
    onpick: (key: string) => void
    /** The id of the squad row that opened the picker. */
    returnFocus: string
  } = $props()

  const SEARCH_ID = 'depth-picker-search'

  /** Focus the search and open its list, as the picker opens. */
  async function openSearch() {
    await tick()
    const search = document.getElementById(SEARCH_ID)
    search?.focus()
    search?.click()
  }

  /**
   * The search binds no value, so it has no × and only ever hands back an
   * option's key.
   */
  function picked(key: string | null) {
    open = false
    onpick(key!)
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content
    class="max-h-[90vh] min-h-[min(30rem,90vh)] content-start gap-4 overflow-y-auto sm:max-w-xl"
    onOpenAutoFocus={(event) => {
      event.preventDefault()
      void openSearch()
    }}
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      document.getElementById(returnFocus)?.focus()
    }}
  >
    <Dialog.Header>
      <Dialog.Title>{title}</Dialog.Title>
    </Dialog.Header>
    <Select id={SEARCH_ID} {label} hideLabel {options} bind:value={() => null, picked} />
  </Dialog.Content>
</Dialog.Root>
