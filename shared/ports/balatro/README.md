# Balatro adapter (experimental)
`profile.jkr` is raw-deflated Lua (`return {...}`); `DecompressionStream('deflate-raw')` with `'deflate'` as a fallback (plain Lua text is also accepted). `lua.js` is a small table parser (strings, numbers, `inf`/`nan`, booleans, nested tables, `["k"]=`, `[1]=`, `k=`, positional items). Stats: `career_stats`, and the counts in `joker_usage`, `consumeable_usage`, `hand_usage`, `voucher_usage`, `deck_usage`.
- **Unconfirmed from a real file:** the usage tables' exact names and shape (`{count=N}` per entry) from community notes. Non-finite numbers are dropped.
