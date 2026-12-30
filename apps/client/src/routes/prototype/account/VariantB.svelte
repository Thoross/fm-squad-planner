<!-- PROTOTYPE B: no card. Titled sections with a hairline between them, laid
     out as `/settings` is. -->
<script lang="ts">
  import { SettingsSection } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { Go } from './states.ts'

  let { email, go }: { email: string; go: Go } = $props()
</script>

<h1 class="mb-6 font-heading text-xl font-semibold">Account</h1>
<div class="max-w-5xl">
  <SettingsSection id="sign-in" title="Sign-in" description="How you get in to your account.">
    <div class="grid gap-1">
      <p class="text-sm font-medium">Email</p>
      <p class="text-md wrap-anywhere">{email}</p>
      <p class="text-sm text-muted-foreground">Your email can’t be changed.</p>
    </div>
    <div class="grid justify-items-start gap-2">
      <p class="text-sm font-medium">Password</p>
      <Button variant="outline" onclick={() => go('password')}>Change password</Button>
    </div>
  </SettingsSection>
  <SettingsSection id="session" title="This browser" description="Your saves stay in your account.">
    <div><Button variant="outline" onclick={() => go('card')}>Sign out</Button></div>
  </SettingsSection>
  <SettingsSection
    id="delete"
    title="Delete account"
    description="Deletes your account and every save in it."
  >
    <div>
      <Button variant="destructive" onclick={() => go('delete')}>Delete account…</Button>
    </div>
  </SettingsSection>
</div>
