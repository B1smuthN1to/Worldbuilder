# Worldbuilder for Lumiverse

*Before you set foot in a new land, what would you like to know about the people who call it home?*

In the Amber Vale, Mara builds ferryboats from the doors of houses lost to the flood. Before each launch, she asks the old owners which bank the boat should call home.

What would happen if two families claimed the same door?

That one question might give you a river that changed course, a ferrymaker with a promise to keep, and a town still deciding who belongs on which side. You can follow that river, or begin somewhere entirely your own. Perhaps you're bound for a desert where traveling libraries carry the only maps to water. Perhaps you're headed to an orbital station where the gardeners remember Earth better than the archives do.

**Worldbuilder** is a Lumiverse extension that helps you give a place a past before you choose a road through it. Each chat has its own collection of **History**, **Characters**, and **Groups**. Write a few details yourself, or invite a model from your saved connections to help you find the threads between them.

You can leave plenty of room for discovery. When a familiar name comes up, Worldbuilder brings the relevant notes into the story prompt alongside anything you've pinned. And if you return to the Vale ten years later, you can ask what's changed while you were away.

*Who runs the ferry now?*

![Worldbuilder’s illustrated lore library, time-skip generator, and prompt preview](docs/worldbuilder.png)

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

Alternatively, if you already have the packaged `Worldbuilder-2.2.0.zip`, extract it directly into `{DATA_DIR}/extensions/`. In either case, check that the manifest is at `{DATA_DIR}/extensions/worldbuilder/spindle.json`, then select **Extensions → Add Extension → Import Local**. Grant permissions and enable the extension.

</details>

## Using it

- **Add or duplicate an entry:** Choose History, Characters, or Groups and enter a title, lore, optional comma-separated keywords, and an optional **Era / chapter** tag. Click any card to expand it. Use the pencil to edit, move, or delete it, or click **Duplicate** on an expanded card to branch a copy.
- **Control chat prompt vs. generation context independently:** Each entry has three independent controls:
  - **Enabled** (switch): whether the entry can enter the chat story prompt.
  - **Pin** (pin icon): always include in the chat prompt while enabled.
  - **Include in lore generation** (layers icon & editor switch): whether this fact is sent as established canon when generating new lore. Turn it off on any card—or turn off **Include new entries in future generation** in the generator—to keep specific facts out of future generation calls.
- **Generate lore & Thinking control:** Pick a saved connection, leave the model override blank or browse/enter a different model ID, and choose a **Thinking effort** from the dropdown (`Inherit`, `Off`, `Low`, `Medium`, `High`, `Extra high (xhigh)`, or `Max`). Your chosen connection, model override, and thinking effort save automatically across chats—even before running a generation. Your saved chat connection is never modified.
- **Story moments, World Tone & Idea Sparks:** Choose **Opening**, **Ongoing scene**, **Time skip**, or **Capture canon** (which distills already-mentioned details from recent chat turns). Add an optional **World tone & lens** saved per chat, click **Idea sparks** (with **Shuffle**) for quick prompts, and optionally customize the base writing preset under **Customize writing preset, macros & regex rules** using clickable prompt variables (`{{target_tokens}}`, `{{min_tokens}}`, `{{max_tokens}}`, `{{length_directive}}`, `{{length_blueprint}}`, plus native Lumiverse macros like `{{char}}` / `{{user}}`) and optional literal or regex find/replace rules.
- **Token & context limits:** Expand **Token & context limits** in the generator to configure **Max output tokens** (`0` = Auto with reasoning headroom, or `256–65,536` with quick `Auto / 4k / 8k / 16k` presets), **Recent turns** (`1–40`), **Chars per turn** (`200–6,000`), **Existing lore budget** (`0–64,000` chars), and **Character card budget** (`500–16,000` chars), **Card extras budget** (`500–16,000` chars for optional greetings, example dialogue, creator notes, and tags), and **World Books budget** (`0–64,000` chars for optional character-attached and global Lumiverse World Books).
- **Weave, Reroll & Cross-links:** Expand any entry to click highlighted **cross-links** and **Mentioned by** backlinks, click **Weave from this** to anchor new generations directly to that entry, or click **Reroll** to replace just that single entry in place (with **Undo reroll**).
- **Timeline, filters & bulk actions:** Toggle **Era timeline** view to group entries by chapter/era, filter by status (`In scene`, `Pinned`, `In gen`, `Excluded from gen`, `Disabled`), or open **Bulk actions** to enable/disable or include/exclude all visible entries in one click.
- **Suggestions & Results:** Opening and time-skip cues appear as dismissible suggestions and never call the model automatically. Valid batches become active immediately with **Undo batch**. Thinking models receive expanded token headroom; if a model exhausts its budget on thinking or returns an empty non-streaming reply, Worldbuilder automatically retries once with reasoning turned off (or via streaming) before reporting the provider stop reason.
- **Appearance (Light / Dark / Auto):** Use the sun/moon button in the header for a quick switch, or choose **Auto**, **Light**, or **Dark** under **Prompt & settings**. Auto follows your Lumiverse or system theme and persists across chats.
- **Native World Book & JSON Export / Import:** Compile a chat’s lore into a **Lumiverse World Book** under **Prompt & settings**—either appending onto an existing lorebook attached to the character card (skipping duplicates) or creating a new World Book (with optional auto-attach to the character)—or export/import validated JSON backups.

## How lore enters a story

The interceptor runs **after** normal Lumiverse prompt assembly, without rewriting your preset. It matches case-insensitive whole-word keyword phrases, titles and distinctive title words against the last six assembled chat turns by default. It does not request embeddings or call an LLM. It favors direct and recent matches; the default cap is six matched entries, **plus all enabled pins**. The settings allow 1–12 turns and 1–20 matches. A large number of pins can consume significant prompt space. Matching is lexical, not semantic; add aliases for synonyms or unsegmented languages.

One labeled system message is inserted immediately before marked chat history, falling back to the first non-system message if history flags are missing. Original preset messages, history identities, and assistant prefills are preserved. Disabled and unrelated records are omitted. No block is inserted for an empty selection, paused world or quiet generation. If the world file can't be read, ordinary chat continues without lore.

## Creative preset and data boundaries

The wording in `src/preset.ts` starts with evidence, asks for connected causes and consequences, and ends with a continuity check. A past event should leave a trace, a character should have an obligation, and a community should have its own interests. An opening builds the past; an ongoing scene adds depth without moving time; a skip contrasts what changed with what endured. Each record should stand on its own because only some will be recalled. You can read the creative preset in the generator. `src/generation.ts` appends precise category counts and a JSON output contract.

The separate **worldbuilding provider** receives your brief, enabled lore (up to 16,000 title/body characters, prioritizing pins and matches), and by default up to 12 recent visible non-system turns (last 1,200 characters each) plus the main character's name, description, personality and scenario. Turn off either context source in the form. Hidden messages, alternate swipes, raw presets, creator notes and card system instructions are not supplied. Pausing prompt injection does not turn off context for an explicit generation. The **chat provider** receives the selected lore with the story prompt. Lumiverse handles credentials. No host data is sent to a third-party service by the UI; fonts and artwork are local.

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
