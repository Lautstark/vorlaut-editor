<script lang="ts">
  /* The folders the browser let go of, said on the page and not only behind
   * the gear.
   *
   * After a reload Chrome may withdraw the permission on both folders this
   * page reads: the one the boards live in (@lautstark/sicherung's Ablage) and
   * the METACOM folder (@lautstark/bildquelle). The page then went on showing
   * the browser's copy - an older board - and no pictures, and the only
   * sentence saying why was in the settings sheet. Somebody reloaded several
   * times and never found it.
   *
   * The notice is sicherung's `FolderAccess`, the same in every Lautstark
   * programme: one button asks for both folders inside the one click. What is
   * this page's is what happens after - the folder is read again, and where
   * it held something other than the copy on screen the page reloads, which is
   * what every other caller of `pullFromFolder()` does (main.ts, the watch,
   * the store panel). The watch main.ts arms only for a folder that answered
   * at start, so a folder that comes back here gets it too.
   *
   * The pictures need nothing: bildquelle tells its subscribers once the
   * index is back, and every picture on the page listens. */
  import FolderAccess from "@lautstark/sicherung/svelte/FolderAccess";
  import { ablageGate, type Gate } from "@lautstark/sicherung/folder-access";
  import { metacomGate } from "@lautstark/bildquelle";
  import { ablage, adopted, watchFolder } from "../data/folder.js";
  import { pullFromFolder } from "../data/store.js";
  import { metacomProvider } from "../data/symbols.js";
  import { LANG } from "../core/boot.js";
  import { words } from "./live.svelte.js";
  import { conflict } from "./conflict.svelte.js";

  const gates = [ablageGate(ablage), metacomGate(metacomProvider)];

  /* sicherung's words are German and English, as `DatenPanel`'s are; `words()`
     is the note that the language moved without a reload. */
  const lang = $derived.by<"de" | "en">(() => {
    words();
    return LANG === "en" ? "en" : "de";
  });

  async function restored(granted: Gate[]): Promise<void> {
    if (!granted.some((gate) => gate.holds === "data")) return;
    if (await pullFromFolder()) { location.reload(); return; }
    if (await adopted()) {
      // Held while the banner waits on the person, as main.ts's watch is.
      watchFolder(() => {
        if (conflict.fromFolder) return;
        void pullFromFolder().then((yes) => { if (yes) location.reload(); });
      });
    }
  }
</script>

<FolderAccess id="folderAccess" {gates} {restored} {lang} />
