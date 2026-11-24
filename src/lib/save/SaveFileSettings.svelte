<!-- The save as a file (ADR 0017), in save settings: export it, or import one
     as a new save. -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { SettingsSection } from '@thoross/fm-squad-planner-design-system'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { activeSave } from './active-save.svelte'
  import { downloadFile } from './download'
  import ImportSave from './ImportSave.svelte'
</script>

<SettingsSection
  id="save-file"
  title="Save file"
  description="A backup of this save, or a save from another browser."
>
  <Field.Group class="max-w-md">
    <Field.Field>
      <div>
        <Button variant="outline" onclick={() => downloadFile(activeSave.toFile())}>
          Export save
        </Button>
      </div>
      <Field.Description>
        Download this save as a file, to keep a backup or open it in another browser.
      </Field.Description>
    </Field.Field>
    <ImportSave />
  </Field.Group>
</SettingsSection>
