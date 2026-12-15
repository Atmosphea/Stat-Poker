# Minecraft (Java) adapter
Reads `stats/<uuid>.json`. Categories `custom, mined, crafted, used, broken, picked_up, dropped, killed, killed_by` become groups; ids are `mc.<group>.<minecraft:id>`.
- Labels from ids (`minecraft:stone` becomes "Stone mined"). Stats ending `_one_cm` are metres; `play_time`, `play_one_minute`, `total_world_time`, `time_since_death`, `time_since_rest`, `sneak_time` (ticks, 20 per second) are hours. `damage_*` stays in the game's own unit.
- Not confirmed from a real file: Bedrock saves (a different format, not supported); stats from mods are read as long as they are in the same JSON layout.
