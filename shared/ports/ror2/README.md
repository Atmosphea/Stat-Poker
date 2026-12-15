# Risk of Rain 2 adapter
Reads the profile XML (`<UserProfile>`), the numeric entries under `<stats>`; a name like `killsAgainst.BeetleBody` becomes group `killsagainst`, key `beetlebody`; plain names (`totalKills`) go in `totals`. Times (`totalTimeAlive...`) become hours.
- **UNCONFIRMED:** no real profile was available and the web had no documentation of the element names. The reader therefore accepts the three plausible shapes (`<stat name="x">N</stat>`, `<stat><name>x</name><value>N</value></stat>`, `<x>N</x>`), anywhere below `<stats>`. A real profile may need the walk in `index.js` tightened. Marked in `questions/a3.md`.
- Item and unlock lists outside `<stats>` are not read.
