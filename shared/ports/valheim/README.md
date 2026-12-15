# Valheim adapter
Wraps the Valheim build's `vendor/core.js` unchanged (byte-identical; `vendor/` is the copy the foundation lane made). Reads `.fch` character saves, profile 46-47.
- **Groups:** the Viking records in the build's 5 groups (`combat`, `travel-world`, `building`, `harvest-crafting`, `deaths-oddities`; copied into `records-data.js` because `records.js` touches the DOM), plus `travel` (distances, metres), `trees` (felled by tier), `bosses` (kills per boss and the four totals), `skills` (level of each skill), and one `col-<category>` group per collection category (11 including "The Hunter"), a count for every item (1,461 items), plus `collection.done`.
- Counts use the build's own "achievement credit" mode (`core.evaluate(..., 'achievement')`), the same numbers the app shows. Hours stats are seconds / 3600.
- The save's id, fingerprint and checksum are never returned; only `playerName`.
- Golden test: `fixtures/private/valheim/` (private, gitignored). The synthetic generator is `tests/fixtures/valheim/gen.mjs` (real SHA-512, profile 46, player data 33).
- Not read: profile 47's new fields beyond what core.js reads; world settings ("Played on") - not a stat.
