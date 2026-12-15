// Synthetic Celeste save. make(seed)
import { rng } from '../../../shared/ports/common.js';
export function make(seed = 1) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const areas = Array.from({ length: 10 }, (_, id) => `<AreaStats ID="${id}" Cassette="false"><Modes><AreaModeStats TotalStrawberries="${n(20)}" Completed="true" SingleRunCompleted="false" TimePlayed="${n(9e10)}" BestTime="${n(9e9)}" Deaths="${n(300)}" /><AreaModeStats TotalStrawberries="0" Completed="false" TimePlayed="0" BestTime="0" Deaths="${n(50)}" /></Modes></AreaStats>`).join('');
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<SaveData xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>Madeline</Name><Time>${n(9e12)}</Time><TotalDeaths>${n(3000)}</TotalDeaths><TotalStrawberries>${n(175)}</TotalStrawberries><TotalGoldenStrawberries>${n(5)}</TotalGoldenStrawberries><TotalJumps>${n(9e4)}</TotalJumps><TotalWallJumps>${n(2e4)}</TotalWallJumps><TotalDashes>${n(9e4)}</TotalDashes><Areas>${areas}</Areas></SaveData>`;
  return { bytes: new TextEncoder().encode(xml), fileName: '0.celeste' };
}
