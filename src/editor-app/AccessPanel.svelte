<script lang="ts">
  /* Bedienung, in the vorlaut-App's export (adr/0028): the three ways a board
   * can answer a touch, as three plain radios, with what the chosen one does
   * said under them. The tablet reads it and nothing in the editor does, which
   * is why it is asked where the package is written.
   *
   * board() inside the expression, never a `$derived` of the board itself: the
   * layout is the same object after choose() writes into it, so a derived
   * layout compares equal and `now` would go on naming the mode from before
   * the press. shell/live.svelte.ts's one rule. A mode is an answer, a string,
   * and that is what may be cached. */
  import { t } from "../shell/live.svelte.js";
  import { board, commit } from "./standing.svelte.js";
  import { PRESS_MODES, pressModeOf, pressName, pressNote } from "./panels.svelte.js";

  const now = $derived(pressModeOf(board()));

  function choose(mode: typeof PRESS_MODES[number]): void {
    const layout = board();
    /* Absent rather than 0, so a Sammlung asking for nothing carries no such
       field - which is what data/app_package.ts reads when it decides whether to
       write the manifest entry at all. */
    if (mode.hold) layout.holdTimeMs = mode.hold;
    else delete layout.holdTimeMs;
    if (mode.release) layout.releaseTimeMs = mode.release;
    else delete layout.releaseTimeMs;
    commit();
  }
</script>

<span class="lbl" id="appPressLabel">{t("ui.app_press")}</span>
<div class="export__radios" role="radiogroup" aria-labelledby="appPressLabel">{#each PRESS_MODES as mode (mode.key)}<label class="export__row"><input type="radio" name="appPressMode" value={mode.key} checked={mode.key === now} onchange={(e) => { if (e.currentTarget.checked) choose(mode); }} />{pressName(mode.key)}</label>{/each}</div>
<p class="note">{[now ? pressNote(now) : "", t("ui.app_press_kept")].filter(Boolean).join(" ")}</p>
