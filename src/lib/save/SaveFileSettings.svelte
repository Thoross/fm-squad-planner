<!-- The save as a file (ADR 0017), in save settings: export it, or import one
     as a new save. -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { activeSave } from './active-save.svelte'
  import { downloadFile } from './download'
  import ImportSave from './ImportSave.svelte'
</script>

<section aria-labelledby="save-file-title" class="mt-8 max-w-xl">
  <h2 id="save-file-title" class="mb-4 font-heading text-xl">Save file</h2>
  <Card.Root>
    <Card.Content>
      <Field.Group>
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
    </Card.Content>
  </Card.Root>
</section>
