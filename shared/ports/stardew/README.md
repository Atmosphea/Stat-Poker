# Stardew Valley adapter
Reads the save (`Saves/<Farm_id>/<Farm_id>`, XML). Version 1.6 keeps `player/stats/Values/item/{key,value}`; older saves keep direct elements (`player/stats/stepsTaken`). Both are read; 1.6's dictionary wins when both give a name.
- Also: hours played, total money earned, the six skill levels and counts of fish species, recipes, achievements and minerals.
- The file has no extension, but the adapter contract forces `accepts` to start with `.`: `['.xml']` is a stand-in and the picker must allow any file (`requests/a3.md`).
- **Unconfirmed from a real file:** the exact 1.6 element names (`Values`, `item`, `key/string`, `value/unsignedInt`) follow the published 1.6 serializer; nothing else is assumed. `SaveGameInfo` is refused.
