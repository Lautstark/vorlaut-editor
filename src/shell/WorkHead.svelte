<script lang="ts">
  /* Everything that acts on the open Sammlung, or reports on it.
   *
   * `name · … · status · what the editor puts there · ⋯`, across the whole
   * content column rather than inside the capped one: with no bar above it, it
   * is the top of the page and reads better as a full-width band than as a
   * short row floating over the middle. The gap is where the auto margin is:
   * the name is at one end, and everything that acts on the Sammlung or reports
   * on it is grouped at the other. The status was next to the name, where a
   * word that comes and goes sat a few characters from a field being typed in;
   * it belongs beside the controls it is reporting on. The count is not in it -
   * the sidebar row already carries one per Sammlung.
   */
  import TitleField from "@lautstark/design/svelte/TitleField";
  import { t } from "./live.svelte.js";
  import { useStatus } from "./dom.js";
  import { useHeadHole } from "./holes.js";
  import { writeName } from "./collections.js";
  import { openCollectionSettings } from "./voices.svelte.js";
  import { chooseExport } from "./collectionExport.svelte.js";
  import { nameCaret, nameOff, namePlaceholder, nameShown } from "./nameField.svelte.js";

  let line: HTMLElement;
  let slot: HTMLElement;

  $effect(() => {
    useStatus(line);
    useHeadHole(slot);
  });
</script>

<div class="workhead">
  <!-- The name IS the field that renames it - @lautstark/design/svelte/TitleField
       now, over the same rename.js it was always over. No dialog and no menu
       entry: renaming a thing you are looking at should be typing over its
       name.
       A field with no visible label: the Sammlung's name is its own heading,
       and a word in front of it would be a second one. So the name has to be
       said to whoever cannot see that, which is `label`.
       `select` is left at its default: the caret arrives here from
       „+ Neue Sammlung", and the name it arrives on is a date somebody is
       meant to type over. No `oninput` either - nothing on this page is drawn
       from the Sammlung's name except the sidebar row, and that row is
       repainted by the write. conventions.md §6.5.
       `disabled` is one of the attributes an <input> carries, and v1.39.0 gave
       the component the rest of them: components.css draws
       `.title-input:disabled`, so a page with no Sammlung open is a state the
       package has always had an answer for. It was set on the element by id
       from an effect here until that release, which was the reach past the
       component §6.0 calls a defect in the spec rather than in the adopter. -->
  <TitleField id="collectionName" label={t("ui.collection_name")}
              value={nameShown()} placeholder={namePlaceholder()}
              write={writeName} caret={nameCaret} disabled={nameOff()} />
  <!-- role="status" is aria-live="polite", and it belongs on the element
       rather than being set when there is something to say: a live region
       has to be in the accessibility tree already when the text lands, or
       the reader has nothing to notice a change in.

       Between the name and the editor's slot in the markup, and drawn at
       the far end by the auto margin on it - so what is read out in order
       is what is read across. It is the first of the group at that end,
       which puts it immediately left of whatever the editor puts there. -->
  <span bind:this={line} class="status" id="status" role="status"></span>
  <span bind:this={slot} class="tools" id="collectionAction"></span>
  <!-- One character wide, and that character is not a word, so it is named -
       which is the whole of `label` on the shared component: the title and the
       accessible name are one string there rather than two written out beside
       each other. conventions.md §6.10.
       The `event.stopPropagation()` this handler carried is gone with the
       markup, and it was never doing anything: menu.js attaches its
       press-outside listener after the list is open, and that listener already
       leaves a click inside a `.menu-anchor` alone. The other three triggers
       in this product never had it. -->
  <!-- conventions.md §3.3's third slot: the one act on the whole Sammlung,
       getting it onto the device it is for - small, like every other button
       on this line. Then a gear for what the Sammlung is set to, its delete
       at the foot of that sheet. That is all there is to do with a Sammlung
       here, so the ⋯ that held two entries is gone (adr/0028, and the mockup
       it was agreed from). -->
  <!-- Exportieren as a glyph, the same weight as the gear beside it: the
       head is the Sammlung's name, and its two acts stay quiet under it.
       The word is the button's name and its tooltip. -->
  <button type="button" class="btn quiet icon sm" id="collectionExport" disabled={nameOff()}
          aria-label={t("ui.collection_export_button")} title={t("ui.collection_export_button")}
          onclick={() => chooseExport()}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9h-1a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1"/><path d="M12 14v-11"/><path d="M9 6l3-3l3 3"/></svg></button>
  <button type="button" class="btn quiet icon sm" id="collectionSettings" disabled={nameOff()}
          aria-label={t("ui.collection_settings")} title={t("ui.collection_settings")}
          onclick={() => void openCollectionSettings()}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-.9 3.4.8 2.4 2.4a1.7 1.7 0 0 0 1.1 2.6c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1.1 2.6c.9 1.5-.8 3.4-2.4 2.4a1.7 1.7 0 0 0-2.6 1.1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1.1c-1.5.9-3.4-.8-2.4-2.4a1.7 1.7 0 0 0-1.1-2.6c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1.1-2.6c-.9-1.5.8-3.4 2.4-2.4a1.7 1.7 0 0 0 2.6-1.1z"/><circle cx="12" cy="12" r="3"/></svg></button>
</div>
