<script lang="ts">
  /* Exporting, one sheet for every Ziel - drawn the way the mockup agreed for
   * adr/0028 had it:
   *
   *   For MetaTalk
   *   (•) Ganze Sammlung          note
   *   ( ) Einzelne Seiten         chosen pages, "+ Seite", note
   *                    [An Tablet senden] [Speichern]
   *   ───────────────────────────────────────────────
   *   In ein anderes Format                         ›
   *
   * The vorlaut-App's box is Bedienung, the talker's is when it falls asleep;
   * both are handed in as `options`. Nothing is written before Speichern or
   * An Tablet senden, and the sheet those open goes straight to work. */
  import Dropdown from "@lautstark/design/svelte/Dropdown";
  import { t } from "./live.svelte.js";
  import type { ExportChoice } from "./collectionExport.svelte.js";

  let { s }: { s: ExportChoice } = $props();
  const Options = $derived(s.options);
  const metaTalk = $derived(s.lead.which === "metatalk");
  const ready = $derived(!metaTalk || s.scope === "all" || s.pages.length > 0);
  let more = $state(false);
  const nameOf = (id: string): string => s.allPages.find((one) => one.id === id)?.name ?? id;
</script>

<h3 class="export__for" id="exportFor">{t(`ui.collection_export_for_${s.lead.which}`)}</h3>

{#if metaTalk}
  <label class="export__opt" class:on={s.scope === "all"}>
    <span class="export__row"><input type="radio" name="exportScope" value="all" checked={s.scope === "all"} onchange={() => { s.scope = "all"; }} />{t("ui.export_scope_all")}</span>
    <span class="note">{t("ui.export_scope_all_note")}</span>
  </label>
  <div class="export__opt" class:on={s.scope === "pages"}>
    <label class="export__row"><input type="radio" name="exportScope" value="pages" checked={s.scope === "pages"} onchange={() => { s.scope = "pages"; }} />{t("ui.export_scope_pages")}</label>
    {#if s.scope === "pages"}
      <div class="export__chips" id="exportPages">
        {#each s.pages as id (id)}<button type="button" class="export__chip on" aria-label={t("ui.export_page_drop", { name: nameOf(id) })} onclick={() => { s.pages = s.pages.filter((one) => one !== id); }}>✓ {nameOf(id)}</button>{/each}
        <Dropdown start class="quiet sm" label={t("ui.export_page_add")} build={(add) => {
          for (const one of s.allPages) {
            if (!s.pages.includes(one.id)) add(one.name, () => { s.pages = [...s.pages, one.id]; });
          }
        }} />
      </div>
    {/if}
    <span class="note">{t("ui.export_scope_pages_note")}</span>
  </div>
{/if}

{#if Options}<div class="export__opt"><Options /></div>{/if}

<div class="export__go">
  {#if s.sends}<button type="button" class="btn" id="exportSend" onclick={() => s.send()}>{t("ui.package_send")}</button>{/if}
  <button type="button" class="btn primary" id="exportLead" disabled={!ready} onclick={() => s.save()}>{t("ui.package_save")}</button>
</div>

{#if s.otherwise.length}
  <!-- A plain row that opens, not a panel: the panel's focus ring drew two
       accent lines across the sheet after every click. -->
  <button type="button" class="export__more" aria-expanded={more} aria-controls="exportOther" onclick={() => { more = !more; }}><span>{t("ui.collection_export_otherwise")}</span><span class="export__chev" aria-hidden="true">›</span></button>
  <div id="exportOther" class="export__other" hidden={!more}>
    {#each s.otherwise as door (door.which)}<button type="button" class="btn choice" onclick={() => s.take(door)}><strong>{t(`ui.collection_export_for_${door.which}`)}</strong><span>{t(`ui.collection_export_for_${door.which}_note`)}</span><span class="choice__loses">{t(`ui.collection_export_loses_${s.lead.which}_${door.which}`)}</span></button>{/each}
  </div>
{/if}
