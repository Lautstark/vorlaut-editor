<script lang="ts">
  /* What the five-key talker's export asks besides the Sammlung itself: how
   * long the device waits before it falls asleep. The device has always read
   * this (ext_vorlaut_sleep_timeout_seconds); the editor had no control for
   * it, so every Sammlung went out at the default.
   *
   * In the export rather than in the Sammlung's settings, because it is about
   * the device and nothing in the editor changes with it (adr/0028). It is
   * still the Sammlung's field, so the next export starts where this one was.
   *
   * Four steps rather than a number field: the device takes anything from
   * SLEEP_MIN to SLEEP_MAX, and nobody setting up a talker thinks in seconds.
   * A value written by something else stays a choice of its own. */
  import Dropdown from "@lautstark/design/svelte/Dropdown";
  import { t } from "./live.svelte.js";
  import { layout as live, touched } from "./live.svelte.js";
  import { save } from "../core/save.js";
  import { SLEEP_DEFAULT } from "../device/layout_facts.js";
  import type { DiyLayout } from "../core/types.js";

  const STEPS = [300, SLEEP_DEFAULT, 1800, 3600];
  const now = $derived((live() as DiyLayout).sleep_timeout_seconds ?? SLEEP_DEFAULT);
  const shown = $derived(STEPS.includes(now) ? STEPS : [...STEPS, now].sort((a, b) => a - b));
  const named = (seconds: number): string => seconds % 3600 === 0
    ? t(seconds === 3600 ? "ui.talker_sleep_hour" : "ui.talker_sleep_hours", { n: seconds / 3600 })
    : seconds % 60 === 0 ? t("ui.talker_sleep_minutes", { n: seconds / 60 })
    : t("ui.talker_sleep_seconds", { n: seconds });

  function choose(seconds: number): void {
    (live() as DiyLayout).sleep_timeout_seconds = seconds;
    touched();
    void save();
  }
</script>

<div class="export__row export__row--split"><span id="talkerSleepLabel">{t("ui.talker_sleep")}</span><Dropdown class="quiet sm" id="talkerSleep" labelledBy="talkerSleepLabel" label={named(now)} build={(add) => {
  for (const seconds of shown) add(named(seconds), () => choose(seconds), { checked: seconds === now });
}} /></div>
<p class="note">{t("ui.talker_sleep_note")}</p>
