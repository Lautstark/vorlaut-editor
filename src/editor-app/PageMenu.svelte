<script lang="ts">
  /**
   * The page's ⋯, at the right end of the facts line (Facts.svelte) rather
   * than beside the name: the name field takes the width it needs, and the
   * line of numbers under it is the page's one row of small print, so its
   * acts sit there too.
   */
  import Overflow from "@lautstark/design/svelte/Overflow";
  import type { AddItem } from "@lautstark/design/menu";
  import { t } from "../shell/live.svelte.js";
  import { chooseExport } from "../shell/collectionExport.svelte.js";
  import { offers } from "../core/targets.js";
  import { askDelete } from "./pageHead.js";
  import { board, commit, page } from "./standing.svelte.js";

  const isHome = $derived(page().id === board().home);

  /* What can be done to this page, behind one ⋯ rather than as buttons in a
     row: two or three words in a row read as one more line of
     the page, and the delete was the loudest of them. The same shape as the
     Sammlung's ⋯ above (conventions.md §3.6) - acts first, the delete last.
     "Zur Startseite machen" only where the Ziel lets the editor choose the
     page a device opens on (core/targets.ts), and not on the page already
     chosen. */
  function pageMenu(add: AddItem): void {
    if (!isHome && offers(board()).choosesHome) {
      add(t("ui.app_page_home_set"), () => { board().home = page().id; commit(); });
    }
    // MetaTalk's Seitenpaket: the export sheet, with this page already ticked.
    if (offers(board()).exportsPages) {
      add(t("ui.app_page_export"), () => { chooseExport({ pages: [page().id] }); });
    }
    add(t("ui.app_page_delete"), () => { void askDelete(page()); }, { danger: true });
  }
</script>

<Overflow id="appPageMenu" label={t("ui.app_page_menu")} build={pageMenu} />
