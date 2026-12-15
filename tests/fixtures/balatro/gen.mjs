// Synthetic Balatro profile.jkr (raw deflate of a Lua table). make(seed) is async because it deflates.
import { rng } from '../../../shared/ports/common.js';
export async function make(seed = 1) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const career = ['c_rounds', 'c_hands_played', 'c_cards_played', 'c_cards_discarded', 'c_jokers_sold', 'c_face_cards_played', 'c_planetarium_used', 'c_single_hand_round_streak', 'c_playing_cards_bought', 'c_shop_rerolls', 'c_dollars_earned', 'c_tarot_reading_used', 'c_losses', 'c_wins', 'c_vouchers_bought', 'c_cards_sold'];
  const jokers = ['j_joker', 'j_greedy_joker', 'j_lusty_joker', 'j_blueprint', 'j_stuntman', 'j_abstract', 'j_ride_the_bus', 'j_hologram'];
  const lua = 'return {["career_stats"]={' + career.map(k => `["${k}"]=${n(5000)}`).join(',') + ',["c_ratio"]=-nan,["c_big"]=1e+100},'
    + '["joker_usage"]={' + jokers.map(k => `["${k}"]={["count"]=${n(40)},["order"]=${n(150)},["wins"]={[1]=2,[2]=1},["losses"]={}}`).join(',') + '},'
    + '["hand_usage"]={["Pair"]={["count"]=' + n(900) + '},["Flush"]={["count"]=' + n(200) + '}},["name"]="a \\"quoted\\" name",["flag"]=true}';
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter(); w.write(new TextEncoder().encode(lua)); w.close();
  const out = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  return { bytes: out, fileName: 'profile.jkr', lua };
}
