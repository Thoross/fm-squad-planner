<!-- PROTOTYPE, throwaway (sc-54). Never merge to main.
     Question: how should `/account` be laid out? ADR 0026 fixes what it says.
     Answer (2026-12-29): C, the identity panel. A and B are kept for the record.
     Three layouts on `?variant=A|B|C`, every state on `?state=`. Data is fake,
     and nothing calls the API. -->
<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import {
    ShellHeader,
    ShellHeaderAccount,
    ShellHeaderContext,
    ShellHeaderEnd,
    ShellHeaderNav,
    ThemeSwitch,
  } from '@thoross/fm-squad-planner-design-system'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import DeleteDialog from './DeleteDialog.svelte'
  import FinalScreen from './FinalScreen.svelte'
  import PasswordDialog from './PasswordDialog.svelte'
  import PrototypeBar from './PrototypeBar.svelte'
  import VariantA from './VariantA.svelte'
  import VariantB from './VariantB.svelte'
  import VariantC from './VariantC.svelte'
  import { EMAIL, LONG_EMAIL, STATES, VARIANTS, type State, type Variant } from './states.ts'

  const LAYOUTS = { A: VariantA, B: VariantB, C: VariantC }
  const SCREENS = ['Depth chart', 'Squad', 'Registration', 'Statistics', 'Transfers', 'Budget']

  const asked = $derived(page.url.searchParams)
  const variant = $derived(
    (asked.get('variant') ?? 'C') in VARIANTS ? ((asked.get('variant') ?? 'C') as Variant) : 'C',
  )
  const at = $derived(
    (asked.get('state') ?? 'card') in STATES ? ((asked.get('state') ?? 'card') as State) : 'card',
  )
  const email = $derived(at === 'long-email' ? LONG_EMAIL : EMAIL)
  const Layout = $derived(LAYOUTS[variant])

  /** A jump from the bar starts the dialog afresh, so no earlier state leaks in. */
  let jumps = $state(0)

  let timer: ReturnType<typeof setTimeout> | undefined

  const show = (nextVariant: Variant, state: State): Promise<void> => {
    clearTimeout(timer)
    return goto(`${resolve('/prototype/account')}?variant=${nextVariant}&state=${state}`, {
      replaceState: true,
      reset: false,
    })
  }
  const go = (state: State): void => void show(variant, state)
  /** Stands in for a request: moves on by itself after a click. */
  const later = (state: State): void => {
    timer = setTimeout(() => go(state), 1_500)
  }
</script>

<svelte:head><title>Account prototype</title></svelte:head>

{#if at.startsWith('deleted')}
  <FinalScreen state={at} {go} />
{:else}
  <ShellHeader>
    <ShellHeaderContext club="Club A" season="2025/26" />
    <ShellHeaderNav
      items={SCREENS.map((label) => ({ label, href: `#${label}`, current: false }))}
    />
    <ShellHeaderEnd>
      <ThemeSwitch />
      <Button variant="outline" size="sm">Save</Button>
      <ShellHeaderAccount
        initials={email.charAt(0).toUpperCase()}
        label={`Account: ${email}`}
        aria-current="page"
      />
    </ShellHeaderEnd>
  </ShellHeader>
  <main class="mx-auto grid w-full max-w-[1680px] content-start gap-4 p-4 pb-24">
    {#if at === 'password-changed'}
      <Alert.Root role="status" class={variant === 'C' ? 'mx-auto max-w-md' : 'max-w-160'}>
        <Alert.Title>Password changed.</Alert.Title>
      </Alert.Root>
    {/if}
    <div><Layout {email} {go} /></div>
  </main>
  <PasswordDialog state={at} {go} {later} />
  {#key jumps}<DeleteDialog state={at} {go} {later} />{/key}
{/if}

{#if import.meta.env.DEV}
  <PrototypeBar
    {variant}
    state={at}
    show={(nextVariant, state) => {
      void show(nextVariant, state).then(() => (jumps += 1))
    }}
  />
{/if}
