// @ts-check
/**
 * Signs on chains (the owner, table.md "Signs: swing out on their chains at the draw, engraved with the
 * stat name; swing harder while the Pot spins at showdown"). Lane A4.
 *
 * Two brass signs hang from rings on the bowl's sides. Each is a damped pendulum (θ'' = −g/L·sinθ
 * − c·θ' plus kicks), swinging out from the bowl (about the ring's tangent). While the Pot spins,
 * the swing's rest angle leans outward with the spin speed squared (the signs fly out). The chains
 * are one instanced mesh of links; the signs carry the engraving the Pot hands them.
 */
import * as THREE from 'three';
import R2P from '../config/r2p.js';
import A4 from '../config/a4.js';

const G = 981; // cm/s²

/**
 * @param {{anim: import('./animator.js').Animator, pivots: {x: number, y: number, z: number, angle: number}[], plate: THREE.Material, link: THREE.Material, markShadows?: (reason?: string) => void}} host
 *   pivots: the rings (pot frame), `angle` = outward direction (radians)
 */
export function createSigns(host) {
  const S = A4.signs;
  const group = new THREE.Group();
  group.name = 'pot:signs';
  const links = A4.signs.links;
  const linkGeo = new THREE.TorusGeometry(0.22, 0.06, 5, 10);
  const chains = new THREE.InstancedMesh(linkGeo, host.link, host.pivots.length * links * 2);
  chains.name = 'pot:chains';
  chains.castShadow = false; // wave 2b row 30: hair-thin links cast no visible shadow; one draw less
  chains.frustumCulled = false;
  const plateGeo = new THREE.BoxGeometry(S.w, S.t, S.h);
  // uv on the front face only matters for the engraving: BoxGeometry gives each face 0…1
  /** @type {{pivot: THREE.Group, swing: THREE.Group, sign: THREE.Mesh, theta: number, omega: number}[]} */
  const list = host.pivots.map((p, i) => {
    const pivot = new THREE.Group();
    pivot.name = `pot:sign-pivot:${i}`;
    pivot.position.set(p.x, p.y, p.z);
    pivot.rotation.z = p.angle; // local +x points outward
    const swing = new THREE.Group();
    pivot.add(swing);
    const sign = new THREE.Mesh(plateGeo, host.plate);
    sign.name = `pot:sign:${i}`;
    // the sign faces outward (its broad faces normal to local x): turn the box so its thin side is along x
    sign.rotation.z = Math.PI / 2;
    sign.position.set(0.35, 0, -(S.chainCm + S.h / 2));
    sign.castShadow = true;
    swing.add(sign);
    group.add(pivot);
    return { pivot, swing, sign, theta: 0, omega: 0 };
  });
  group.add(chains);

  let wasBusy = false;
  let out = 0;            // 0 = stowed, 1 = hanging on full chains
  let spin = 0;           // 0…1 the Pot's spin speed (fraction of top speed)
  let text = '';
  const L = (S.chainCm + S.h / 2);
  const W0 = Math.sqrt(G / L); // the pendulum's natural rate, rad/s
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const wp = new THREE.Vector3();
  // the links stand vertically (their ring in a vertical plane), every other one turned 90°
  const QA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const QB = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2).multiply(QA);

  function place() {
    let k = 0;
    for (const s of list) {
      s.swing.rotation.y = -s.theta; // positive θ = outward
      const vis = out > 0.01;
      s.sign.visible = vis;
      s.sign.scale.setScalar(Math.max(0.001, out));
      s.sign.position.z = -(S.chainCm * out + S.h / 2 * out);
      s.pivot.updateMatrix(); s.swing.updateMatrix();
      // chain links from the ring down to the sign's top, alternating 90° turns
      for (let j = 0; j < links * 2; j++) {
        const f = j / (links * 2 - 1);
        const z = -S.chainCm * out * f;
        v.set(0, 0, z);
        sc.setScalar(vis ? 1 : 0.0001);
        m4.compose(v, j % 2 ? QB : QA, sc).premultiply(s.swing.matrix).premultiply(s.pivot.matrix);
        chains.setMatrixAt(k++, m4);
      }
    }
    chains.instanceMatrix.needsUpdate = true;
    chains.visible = out > 0.01;
    void wp;
  }
  place();

  host.anim.loop((dt) => {
    if (out <= 0.001 && spin <= 0.001) return false;
    const s = Math.min(dt, 50) / 1000;
    const lean = (S.spinLeanDeg * Math.PI / 180) * spin * spin;
    let moving = false;
    for (const p of list) {
      // integrate in two half steps for stability
      // WP-04 item 1: the swing's size (angle and speed together); its last couple of degrees die quickly
      // (chain friction), so a kick settles in ~3 s, not 6 s of sub-pixel wobble at full frame rate
      const amp = Math.hypot(p.theta - lean, p.omega / W0);
      const damp = amp < R2P.idle.signTailRad ? R2P.idle.signTailDamping : S.damping;
      for (let h = 0; h < 2; h++) {
        const acc = -(G / L) * Math.sin(p.theta - lean) - damp * p.omega;
        p.omega += acc * s / 2; p.theta += p.omega * s / 2;
      }
      // a swing under ~0.7° (a fraction of a pixel on the 3.4 cm chain) comes to rest
      if (Math.hypot(p.theta - lean, p.omega / W0) > R2P.idle.signRestRad) moving = true;
      else if (!host.anim.running('signs')) { p.theta = lean; p.omega = 0; }
    }
    place();
    const busy = moving || host.anim.running('signs');
    // WP-04 pass 2: the signs cast shadows; one refresh per moved frame, and one with their rest pose
    if (busy || wasBusy) host.markShadows?.('pot:signs');
    wasBusy = busy;
    return busy;
  }, 'p:signs');

  return {
    group, chains, list,
    get text() { return text; },
    get out() { return out; },
    /** Swing angles, degrees (tests). */
    angles: () => list.map(p => +(p.theta * 180 / Math.PI).toFixed(2)),
    /** @param {string} t @param {(text: string) => void} [engrave] */
    show(t, engrave) {
      text = String(t ?? '');
      engrave?.(text);
      for (const p of list) { p.omega += S.kick * (0.8 + 0.4 * Math.random()); }
      return host.anim.run(700, k => { out = 1 - (1 - k) ** 3; place(); }, 'signs');
    },
    /** Add swing energy. @param {number} k 0–1 */
    swing(k) { const e = Math.max(0, Math.min(1, Number(k) || 0)); list.forEach((p, i) => { p.omega += S.kick * e * (i % 2 ? -1 : 1) * 1.4; }); },
    /** A touch on one sign (i = -1: both), rad/s (table/react.js). @param {number} i @param {number} w */
    nudge(i, w) { list.forEach((p, j) => { if (i < 0 || i === j) p.omega += w; }); },
    /** The Pot's spin speed, 0–1 (the signs lean out). @param {number} k */
    setSpin(k) { spin = Math.max(0, Math.min(1, k)); },
    hide() { return host.anim.run(400, k => { out = (1 - k) ** 2; place(); }, 'signs'); },
    dispose() { linkGeo.dispose(); plateGeo.dispose(); chains.dispose(); },
  };
}
