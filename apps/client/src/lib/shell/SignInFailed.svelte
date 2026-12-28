<!-- A sign-in that didn't complete (ADR 0025 §3): a toast over whatever page the
     user came back to. -->
<script lang="ts">
  import { session } from '#lib/auth/session.svelte.ts'
  import Toast from './Toast.svelte'
</script>

{#if session.signInFailed}
  <Toast ondismiss={() => (session.signInFailed = false)}>Sign-in didn't complete.</Toast>
{/if}
