<!-- The shell while the account is asked for a save (ADR 0009 §8): the band and
     blank rows. It says it is waiting on the server only once it is, which is
     after the session is restored (ADR 0025 §6). -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { ShellHeader } from '@thoross/fm-squad-planner-design-system'
  import { session } from '#lib/auth/session.svelte.ts'
  import LoadingRows from './LoadingRows.svelte'
  import ServerWait from './ServerWait.svelte'

  /** A page's own placeholder, for the blank rows. */
  let { children }: { children?: Snippet } = $props()
</script>

<ShellHeader>
  <span class="text-base font-semibold">FM Squad Planner</span>
</ShellHeader>
<main class="mx-auto grid w-full max-w-[1680px] gap-4 p-4">
  {#if session.status.kind === 'signed-in'}
    <ServerWait waiting="Opening your save…" />
  {:else}
    <p class="text-sm text-muted-foreground" role="status">Checking your account…</p>
  {/if}
  {#if children}{@render children()}{:else}<LoadingRows />{/if}
</main>
