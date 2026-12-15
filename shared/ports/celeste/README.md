# Celeste adapter
Reads `Saves/0.celeste` (`<SaveData>`): TotalDeaths, Strawberries, GoldenStrawberries, Jumps, WallJumps, Dashes, HeartGems, Cassettes; `Time` in 100 ns ticks becomes hours; per-chapter deaths and strawberries summed over the A/B/C sides.
- Best times are skipped on purpose (lower is better; every stat here must be higher-wins).
- **Unconfirmed from a real save:** the attribute names on `AreaModeStats` (`Deaths`, `TotalStrawberries`) and element names follow the game's source; absent ones are simply left out.
