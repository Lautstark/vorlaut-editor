<script lang="ts">
  /* The page on screen, as the grid it will be on the tablet. */
  import { page, board } from "./standing.svelte.js";
  import { byDistance } from "./pages.js";
  import { readAhead } from "../backend/index.js";
  import { layout } from "../shell/live.svelte.js";
  import Cell from "./Cell.svelte";

  /* The seats are derived and the layout is not - see the head of
     shell/live.svelte.ts. `on` is the exception that proves the rule: page()
     answers with a *different* page object when somebody moves, which is
     exactly when the cells below need to hear about it. */
  const on = $derived(page());
  const gap = $derived(board().firstColumnGap === true);
  const seats = $derived(Array.from(
    { length: board().grid.rows * board().grid.columns },
    (_unused, at) => ({
      row: Math.floor(at / board().grid.columns),
      col: at % board().grid.columns,
    })));

  /* The pictures of the other pages, read while nobody is waiting for them -
     see readAhead() for what that is worth and why one at a time. Every page,
     the nearest first (byDistance): this read only the first four this page
     leads to, and the page in the report was neither - one of twenty a start
     page leads to, opened from the list, and every picture on it a call into
     the folder. Where they are kept, and why all of them fit, is pictureHeld()
     in backend/local.ts.

     Held as one string, so that a redraw which leaves the list as it was - an
     edit, a word typed - does not start the reading over. A different page is
     a different string, which withdraws the reading for the last one. The
     pause lets the page's own pictures be asked for first.

     **And every redraw is a second start**, the way it is a second chance for
     Picture.svelte. A folder that arrives after the board does - restored at
     boot, which finishes after the first drawing, or connected in the gear -
     ends in a render(), and a reading that started before it found nothing to
     read. Starting over costs a lookup a picture and no call into the folder
     for every picture already read. */
  const ahead = $derived(byDistance(board(), on.id)
    .flatMap((next) => next.buttons.map((one) => one.symbol))
    .filter(Boolean).join("\n"));
  $effect(() => {
    layout();
    if (!ahead) return;
    const references = ahead.split("\n");
    const run = new AbortController();
    const start = setTimeout(() => void readAhead(references, run.signal), 250);
    return () => { clearTimeout(start); run.abort(); };
  });
</script>

<!-- The gap the package asks a viewer for, drawn here too - see
     AppLayout.firstColumnGap. The board on this screen is a picture of the
     board on the tablet, and a hint that only showed up after export would be a
     setting somebody had to take on faith. -->
<div class="grid" id="appGrid" class:grid--gap={gap} style="--rows:{board().grid.rows};--cols:{board().grid.columns}">{#each seats as seat (`${seat.row},${seat.col}`)}<Cell {on} row={seat.row} col={seat.col} />{/each}</div>
