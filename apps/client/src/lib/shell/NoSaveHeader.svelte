<!-- The header where no save is open, so there is no club, nav or save menu to
     show: the app's name and the account button (ADR 0026 §2). -->
<script lang="ts">
  import { ShellHeader, ShellHeaderEnd, ThemeSwitch } from '@thoross/fm-squad-planner-design-system'
  import { resolve } from '$app/paths'
  import AccountButton from './AccountButton.svelte'
</script>

<ShellHeader>
  <span class="text-base font-semibold">FM Squad Planner</span>
  <ShellHeaderEnd>
    <ThemeSwitch />
    <AccountButton returnTo={resolve('/(app)')} />
  </ShellHeaderEnd>
</ShellHeader>
