<!-- Storage blocked at boot (ADR 0003 §5): a full-page screen, and no
     memory-only mode to fall back to. -->
<main class="blocked">
  <h1>This browser is preventing FM Squad Planner from keeping a plan</h1>
  <p>
    FM Squad Planner keeps your save in this browser's site storage, and the browser is refusing it.
    Nothing you entered could be kept, so the planner won't start.
  </p>
  <p>To fix it:</p>
  <ul>
    <li>allow site data (cookies and site storage) for this site in the browser's settings</li>
    <li>or leave private browsing, which some browsers run without storage</li>
  </ul>
  <p>Then reload the page.</p>
</main>

<style>
  .blocked {
    max-width: 36rem;
    margin: var(--space-7) auto;
    padding: 0 var(--space-4);
    display: grid;
    gap: var(--space-3);
  }
  h1 {
    font-size: var(--text-lg);
  }
  ul {
    list-style: disc;
    padding-left: var(--space-5);
  }
</style>
