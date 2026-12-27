<!-- A card of blank rows, where an account's rows will be. -->
<div
  class="w-full max-w-160 divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)"
  aria-hidden="true"
>
  {#each [0, 1] as row (row)}
    <div class="grid gap-2 px-4 py-4 sm:px-6">
      <div class="h-3.5 w-33 rounded-sm bg-(--surface-2)"></div>
      <div class="h-3 w-55 max-w-full rounded-sm bg-(--surface-2)"></div>
    </div>
  {/each}
</div>
