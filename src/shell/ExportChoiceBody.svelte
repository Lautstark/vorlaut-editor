<script lang="ts">
  /* Exporting, one sheet for every Ziel (adr/0028).
   *
   * At the top, the device this Sammlung is for: what the file becomes there,
   * whatever that device asks before it is written, and the one button that
   * writes it. Under a fold, what else the Sammlung can honestly be written
   * as, each with what it loses on the way.
   *
   * A press on either does not write yet: the talker and the vorlaut-App both
   * open the sheet that names the Sammlung, synthesises and asks again; only
   * MetaTalk's file is ready at once, because nothing in it is spoken. */
  import { t } from "./live.svelte.js";
  import type { ExportChoice } from "./collectionExport.js";
  import Panel from "@lautstark/design/svelte/Panel";

  let { s }: { s: ExportChoice } = $props();
  const Options = $derived(s.options);
</script>

<h3 class="export__for" id="exportFor">{t(`ui.collection_export_for_${s.lead.which}`)}</h3>
<p class="note">{t(`ui.collection_export_for_${s.lead.which}_note`)}</p>
{#if Options}<div class="export__options"><Options /></div>{/if}
<div class="row row--apply"><button type="button" class="btn primary" id="exportLead" onclick={() => s.take(s.lead)}>{t("ui.export_go")}</button></div>

<!-- The fold. `group=""` keeps it out of the settings sheet's accordion, which
     shares this document: the empty string is the platform's "member of no
     group" (measured in Chromium on 2026-09-17). Closed on every open: the
     Sammlung's own device is the only thing to press until somebody says
     otherwise. A card fires rather than selects - there is no second question
     behind it. -->
{#if s.otherwise.length}<Panel group="" section={t("ui.collection_export_otherwise")}
  >{#each s.otherwise as door (door.which)}<button type="button" class="btn choice" onclick={() => s.take(door)}><strong>{t(`ui.collection_export_for_${door.which}`)}</strong><span>{t(`ui.collection_export_for_${door.which}_note`)}</span><span class="choice__loses">{t(`ui.collection_export_loses_${s.lead.which}_${door.which}`)}</span></button>{/each}</Panel
>{/if}
