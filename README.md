# Worldbuilder for Lumiverse

*Before you set foot in a new land, what would you like to know about the people who call it home?*

In the Amber Vale, Mara builds ferryboats from the doors of houses lost to the flood. Before each launch, she asks the old owners which bank the boat should call home.

What would happen if two families claimed the same door?

That one question might give you a river that changed course, a ferrymaker with a promise to keep, and a town still deciding who belongs on which side. You can follow that river, or begin somewhere entirely your own. Perhaps you're bound for a desert where traveling libraries carry the only maps to water. Perhaps you're headed to an orbital station where the gardeners remember Earth better than the archives do.

**Worldbuilder** is a Lumiverse extension that helps you give a place a past before you choose a road through it. Each chat has its own collection of **History**, **Characters**, and **Groups**. Write a few details yourself, or invite a model from your saved connections to help you find the threads between them.

You can leave plenty of room for discovery. When a familiar name comes up, Worldbuilder brings the relevant notes into the story prompt alongside anything you've pinned. And if you return to the Vale ten years later, you can ask what's changed while you were away.

*Who runs the ferry now?*

![Worldbuilder’s illustrated lore library, connected lore generator, and prompt preview](docs/worldbuilder.png)

![Worldbuilder in dark mode — moonlit Amber Vale library, generator, and appearance settings](docs/worldbuilder-dark.png)

## Install in Lumiverse

1. Go to **Extensions → Add Extension → Install from Source** and paste this URL:

   ```text
   https://github.com/B1smuthN1to/Worldbuilder
   ```

2. Select `main`, review the [permissions](#creative-preset-and-data-boundaries), install, and enable **Worldbuilder**. Ask your server admin to grant any pending permissions. If you grant permissions after enabling, disable and re-enable the extension to register the interceptor.
3. Open a chat and choose **World** in the drawer. You can also find Worldbuilder in the chat **Extras** menu or command palette.

Use a current Lumiverse build with Spindle frontend/backend UUIDs, user storage, raw generation, and prompt interceptors. The extension targets `lumiverse-spindle-types` 0.6.88. You can write entries by hand without a model. To generate lore, save at least one LLM connection in Lumiverse.

<details>
<summary>Prefer to install locally?</summary>

As the server owner or admin, [download the repository ZIP](https://github.com/B1smuthN1to/Worldbuilder/archive/refs/heads/main.zip) and extract it. Copy `spindle.json`, `dist/`, and `licenses/` from the extracted folder into `{DATA_DIR}/extensions/worldbuilder/`. The compiled bundles are included; no build is needed.

Alternatively, if you already have the packaged `Worldbuilder-2.3.0.zip`, extract it directly into `{DATA_DIR}/extensions/`. In either case, check that the manifest is at `{DATA_DIR}/extensions/worldbuilder/spindle.json`, then select **Extensions → Add Extension → Import Local**. Grant permissions and enable the extension.

</details>

## Using it

### Find and edit lore

- Choose **All**, **History**, **Characters**, or **Groups**. The category you select is the starting category for both **Add entry** and **Generate lore**. Open a card to read the full entry, follow cross-links and **Mentioned by** links, or **Duplicate** it. The pencil opens the editor, where you can also move or delete the entry.
- **Search** titles, text, eras and keywords. Combine search with **Any status** → **In scene**, **Pinned**, **In generation**, **Not in generation**, or **Disabled**. Category counts reflect the current folder, search and status. **Clear** resets all filters. Use the clock to group dated entries by era, or **Bulk actions** to change only the visible results. Back navigation keeps your filters and timeline view.
- Each entry has independent controls. The **switch** allows it into the chat prompt, the **pin** keeps it there while enabled, and the **layers** icon controls whether it can inform future lore generation. Disabling an entry in chat does not exclude it from generation.
- **Preview** shows the entries matching the current scene and why they matched. Select a title to jump to its card, or **Read the inserted text** to see the full block. Use the sliders in the header for **Prompt & settings** to pause injection, adjust matching, and control suggestions.

### Organize entries in folders

![Color-coded folders in World entries and the folder editor](docs/folders.png)

- Select the **New folder** icon (folder with a plus) beside **World entries**. Name it and choose a swatch or a custom color. The pencil beside a folder lets you rename, recolor or delete it. Deleting a folder moves its entries to **Unfiled**.
- Select a folder to see its entries across categories. **Add entry** and **Generate lore** default to that folder. Choose **All folders** to see everything again.
- Change **Folder** in an entry’s editor, or filter the library and choose **Bulk actions → Move visible entries to**. Check the count before selecting **Move**. Each entry belongs to at most one folder.
- Folders are per chat. They organize the library without changing prompt matching or which entries the model can use.

### Generate lore

1. Check the **Writing model** summary. Expand it to change the saved connection, **Browse models** or enter a model ID, and select **Thinking effort**. These preferences save automatically across chats without modifying your chat connection.
2. Choose **Opening**, **Ongoing scene**, **Time skip**, or **Capture canon**. Opening and time-skip cues prefill the form; they never call the model automatically. Write a brief or expand **Idea sparks**. The optional **World tone & lens** is saved per chat. To anchor a generation to one entry, use **Weave from this** on its expanded card.
3. Under **What to create**, choose categories and 1–100 entries per category. Set **Tokens per entry** (60–2,000) and **Length enforcement**: **Flexible** aims for a target, **Target band** refines outliers, and **Hard ceiling** caps length. Use **Include new entries in future generation** to control the layers switch on generated entries.
4. Check **Story context** for sources sent to the model. **Token & context limits** controls recent turns, per-source token budgets and maximum output per wave (`0` = Auto or `256–65,536` tokens). **Writing preset & rules** contains the editable preset, clickable variables such as `{{target_tokens}}`, Lumiverse macros like `{{char}}` and `{{user}}`, and literal or regex replacements. If a field needs correction, use the message above Generate to jump to it.
5. Large batches run in waves. **Stop** preserves completed waves; **Undo batch** removes the batch. To replace one entry instead, choose **Reroll** on its card. You can stop a reroll while it runs or use **Undo reroll** after it finishes.

### Appearance and backups

Use the sun/moon button for a quick theme switch. Under **Prompt & settings**, choose **Auto**, **Light**, or **Dark** across chats. Auto follows Lumiverse or your system theme.

In the same panel, expand **Export to Lumiverse World Book** to append lore to an attached book (skipping duplicates) or create a new one and optionally attach it to the character. **JSON backup** preserves entries, switches, folders and colors. Importing into another chat merges folders by name, keeps existing colors and skips duplicate entries. Older backups without folders still work.

## How lore enters a story

The interceptor runs **after** normal Lumiverse prompt assembly, without rewriting your preset. It matches case-insensitive whole-word keyword phrases, titles and distinctive title words against the last six assembled chat turns by default. It does not request embeddings or call an LLM. It favors direct and recent matches; the default cap is six matched entries, **plus all enabled pins**. The settings allow 1–12 turns and 1–20 matches. A large number of pins can consume significant prompt space. Matching is lexical, not semantic; add aliases for synonyms or unsegmented languages.

One labeled system message is inserted immediately before marked chat history, falling back to the first non-system message if history flags are missing. Original preset messages, history identities, and assistant prefills are preserved. Disabled and unrelated records are omitted. No block is inserted for an empty selection, paused world or quiet generation. If the world file can't be read, ordinary chat continues without lore.

## Creative preset and data boundaries

The wording in `src/preset.ts` starts with evidence, asks for connected causes and consequences, and ends with a continuity check. A past event should leave a trace, a character should have an obligation, and a community should have its own interests. An opening builds the past; an ongoing scene adds depth without moving time; a skip contrasts what changed with what endured. Each record should stand on its own because only some will be recalled. You can read the creative preset in the generator. `src/generation.ts` appends precise category counts and a JSON output contract.

The separate **worldbuilding provider** receives your brief, selected anchor if any, and by default up to 4,000 tokens of lore marked for generation, 12 recent visible non-system turns (up to 300 tokens each), and the main character’s name, description, personality and scenario. You can turn off these sources independently under **Story context**. Eligible titles may also be sent to avoid duplicates. Card extras (including greetings, example dialogue, creator notes and tags) and character-attached or global World Books are opt-in. Pausing prompt injection does not turn off context for an explicit generation. The **chat provider** receives the selected lore with the story prompt. Lumiverse handles credentials. No host data is sent to a third-party service by the UI; fonts and artwork are local.

| Spindle permission | Use |
| --- | --- |
| `chats` | Verify chat ownership and read the name and main character ID. |
| `chat_mutation` | Read a lean tail of messages for suggestions, preview and context. No message writes. |
| `characters` | Read the main card when requested. No card writes. |
| `generation` | Look up saved connections and available models; generate through the selected profile. |
| `interceptor` | Insert matching lore with Prompt Breakdown attribution. |
| `world_books` | Export this chat’s lore into a reusable native Lumiverse World Book, and optionally read attached/global World Books during lore generation when toggled on. |

World files use **Spindle user storage**, `worlds/<chatId>.json`. Changing chats switches worlds; the extension does not automatically merge forks or delete saved files when a chat is removed. Model requests are bounded to 150 seconds. The backend checks each world's revision before committing to avoid overwriting simultaneous edits. A conflict requires reloading the current world.

## Offline preview, development and verification

After building the preview with the commands below, open `preview.html` in a modern browser for an interactive local demo with fictional chats and a **simulated provider**. No server or API key is needed. Reload to reset. This is not a live Lumiverse installation. The sample data and fake provider are confined to the demo, never shipped in the runtime bundles.

From the repository root with [Bun](https://bun.sh/) installed:

```sh
bun install --frozen-lockfile
bun run check
bun run test
bun run build
bun run preview          # writes preview.html from the compiled bundles
bunx playwright install chromium --only-shell
bun run test:browser     # needs Chromium system libraries
bash scripts/package.sh  # needs zip; writes install and editable archives in release/
```

`src/service.ts` registers the backend; `src/recall.ts` handles prompt selection; `src/frontend.ts` owns the drawer and lifecycle; `src/ui/` holds the views. The build bundles Preact, DM Sans and Fraunces; see `licenses/`. Browser tests run both actual bundles against a mock Spindle host. For a live smoke test, save a unique keyword, use it in a turn, inspect Prompt Breakdown, disable the entry, then repeat. Generate a small batch with a different model and check the provider request and unchanged chat model. This requires your own Lumiverse server and provider access.

**Rollback:** Pause injection or disable the extension to stop it without deleting worlds. Export each world before uninstalling, replacing files or clearing storage. To revert an update, disable Worldbuilder, restore the prior `repo` files without touching user storage, and re-enable. Treat uninstall as destructive.
