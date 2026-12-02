<script lang="ts">
  /* A MetaTalk key's colour, as a row of swatches rather than a list of
   * names: "no colour" first, MetaTalk's own colours, a colour of one's own
   * last. The colours are the answer, so they are what is shown - a list
   * reading "Light blue" asks somebody to imagine the very thing they are
   * choosing.
   *
   * Copied from bildhaft's PaletteRow (src/ui/PaletteRow.svelte), swatch for
   * swatch, so a colour is picked alike across the family. Copied rather than
   * shared because the two pick from different palettes and nothing else of
   * them is common yet; the day a third product wants one, it belongs in
   * @lautstark/design.
   */
  import { t } from "../shell/live.svelte.js";
  import { KEY_COLORS } from "../data/metatalk.js";

  let { value, labelledBy, describedBy, onPick }: {
    /** AppButton.keyColor, "" for none. */
    value: string;
    labelledBy: string;
    describedBy: string;
    onPick: (next: string) => void;
  } = $props();

  const own = $derived(!!value && !KEY_COLORS.some((one) => one.hex === value));
</script>

<div class="keycolors" role="group" aria-labelledby={labelledBy} aria-describedby={describedBy || undefined}><button class="keycolors__swatch keycolors__swatch--none" type="button" title={t("ui.keycolor_none")} aria-label={t("ui.keycolor_none")} aria-pressed={!value} onclick={() => onPick("")}></button>{#each KEY_COLORS as one (one.key)}<button class="keycolors__swatch" type="button" style:--c={one.hex} title={t(`ui.keycolor_${one.key}`)} aria-label={t(`ui.keycolor_${one.key}`)} aria-pressed={value === one.hex} onclick={() => onPick(one.hex)}></button>{/each}<!-- A colour of one's own: the wheel, with the browser's picker behind it.
     Its middle shows the colour once there is one, so a key read with a colour
     from outside these five still shows which. --><label class="keycolors__wheel" class:keycolors__wheel--on={own} style:--c={own ? value : undefined} title={t("ui.keycolor_pick_own")}><input class="keycolors__own" type="color" value={own ? value : "#e83020"} aria-label={t("ui.keycolor_pick_own")} onchange={(event) => onPick(event.currentTarget.value.toLowerCase())} /></label></div>
