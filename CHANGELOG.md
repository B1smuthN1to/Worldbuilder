# Changelog

## Version 2.1.0
- **Thinking effort dropdown with `xhigh` and `max`:** Replaced the Thinking effort pills with a clean dropdown supporting `Inherit`, `Off`, `Low`, `Medium`, `High`, `Extra high (xhigh)`, and `Max`, with matching automatic token headroom.
- **Persistent connection, model & thinking selection:** Your chosen connection, model override, thinking effort, and generator preferences now save immediately when changed and carry over to new chats—no need to reconfigure before every run.
- **Append to card’s World Book or create a new one:** Under **Prompt & settings → Export to Lumiverse World Book**, choose between adding entries onto an existing lorebook attached to your character card (automatically skipping duplicates) or creating a new World Book (with an option to attach it directly to the character card).
- **Functionality & UI/UX audit fixes:** Fixed `reroll` using the full 150s timeout, cancellation, World Books/card extras context, and safe fallback when a saved connection is deleted; added pagination for large World Books (>200 entries); fixed custom non-step-multiple token/context inputs submitting cleanly even when collapsed; fixed the search box focus trap, cross-link re-jumping, dynamic sticky header/footer alignment in Lumiverse’s drawer, WCAG contrast on muted cards/counts/icons, and keyboard focus on Back navigation.

## Version 2.0.2
- **Optional Lumiverse World Books in generation context:** Added a **Lumiverse World Books** toggle under **Story context & limits** (with a configurable character budget) so you can choose whether character-attached and globally active lorebooks inform newly generated world lore.
- **Optional card greetings, example dialogue, creator notes & tags:** Added a **Card greeting, examples & tags** toggle (with its own character budget) so you have full control over whether greetings, example messages, alternate greetings, creator notes, and tags are included alongside core character details.
- *Special thanks to **Zennox** for suggesting the idea of optionally bringing World Books, greetings, and additional card details into worldbuilding generation context!*

## Version 2.0.1
- **Fixed scrolling inside the interface:** Worldbuilder now flows naturally inside Lumiverse's drawer panel so scrolling works smoothly anywhere over the interface instead of getting caught on an inner scroll box.
- **UI polish:** Improved typing in the Max output tokens field, automatic scroll-into-view when clicking cross-links and backlinks, smarter Auto dark-mode detection matching Lumiverse's background, cleaner dark dropdown option contrast, and tighter card header spacing on narrow screens.

## Version 2.0.0
- Added **Dark Mode** (`Auto`, `Light`, and `Dark`) with moonlit Amber Vale artwork and a quick header switch.
- Fixed blank-reply errors on reasoning and thinking models with expanded output headroom, automatic fallback retry, and clearer diagnostics.
- Added **Weave from this entry**, **World tone & lens**, **Idea sparks**, **Capture canon**, **Living Timeline** era grouping, **Editable writing preset**, **Card cross-links & backlinks**, **Single-entry Reroll & Duplicate**, **Thinking effort** controls, **Token & context limits**, **Per-entry generation inclusion/exclusion**, **Bulk actions**, and **Export to Lumiverse World Book**.
