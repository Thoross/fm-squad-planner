<!-- Where Kinde sends the user back (ADR 0025 §3). The session finishes the
     sign-in, then this goes on to the page it started from, replacing the
     history entry so Back never returns to a used code. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { goto } from '$app/navigation'
  import { session } from '#lib/auth/session.svelte.ts'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'

  onMount(async () => {
    const url = await session.start()
    // A checked absolute URL on this origin, so there is nothing to resolve.
    // eslint-disable-next-line svelte/no-navigation-without-resolve
    await goto(url!, { replaceState: true })
  })
</script>

<svelte:head>
  <title>Signing in · FM Squad Planner</title>
</svelte:head>

<p class="flex items-center gap-2 p-4 text-(--text-muted)" role="status">
  <Spinner aria-hidden="true" />
  Signing you in…
</p>
