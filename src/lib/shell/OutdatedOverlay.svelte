<!-- A save newer than this build (ADR 0003 §4): a blocking overlay that only a
     reload clears. Escape doesn't close it, and nothing is dropped from the
     queue. -->
<script lang="ts">
  let dialog: HTMLDialogElement

  $effect(() => {
    dialog.showModal()
  })
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="outdated-title"
  oncancel={(event) => event.preventDefault()}
>
  <h2 id="outdated-title">A newer version is open</h2>
  <p>Your save was opened by a newer version of FM Squad Planner. Reload to continue.</p>
  <!-- A full page load of this very URL, so the newer build is fetched. Not an
       app route, so there is nothing to resolve. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a href={location.href} data-sveltekit-reload>Reload</a>
</dialog>

<style>
  dialog {
    max-width: 28rem;
    padding: var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  h2 {
    font-size: var(--text-md);
    margin-bottom: var(--space-2);
  }
  a {
    display: inline-block;
    margin-top: var(--space-4);
  }
</style>
