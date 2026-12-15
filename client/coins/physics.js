// @ts-check
/**
 * Thrown coins' physics (the owner, table.md "Holding and throwing": `cannon-es`, coins as cylinders on
 * the table plane, at most 60 live bodies; a coin that sleeps becomes a static instance again).
 * Lane B2. Pure of the DOM and of three.js, so the unit tests run it in Node.
 *
 *   world = createPhysics()
 *   world.add({id, kind, x, y, z, vx, vy, vz, spin, tilt})  → false when 60 bodies are live already
 *   world.step(dtMs)                                           → ids that went to sleep this step
 *   world.read(id)                                             → {x, y, z, qx, qy, qz, qw, speed} or null
 *   world.remove(id), world.count, world.ids()
 *
 * Units: cm, cm/s, gravity 980 cm/s². The table is the plane z = 0 with its normal up; coins are
 * cylinders whose axis is z (flat). A coin at rest on another rests tilted, so the owner flattens
 * sleepers (field.js `settle`) into the deterministic stacks every client works out the same way.
 */
import * as CANNON from 'cannon-es';
import { COINS, TABLE } from '../../shared/config.js';
import B2 from '../config/b2.js';
import { THICK } from './logic.js';

/** @typedef {'G'|'S'|'K'} Kind */

export function createPhysics() {
  const P = B2.physics;
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, -P.gravity) });
  world.allowSleep = true;
  world.solver.iterations = P.solverIterations;
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.defaultContactMaterial.friction = P.friction;
  world.defaultContactMaterial.restitution = P.restitution;
  world.defaultContactMaterial.contactEquationStiffness = 1e7;
  world.defaultContactMaterial.contactEquationRelaxation = 3;
  const cloth = new CANNON.Material('cloth'), metal = new CANNON.Material('metal');
  world.addContactMaterial(new CANNON.ContactMaterial(cloth, metal, { friction: P.friction, restitution: P.restitution * 0.7 }));
  world.addContactMaterial(new CANNON.ContactMaterial(metal, metal, { friction: P.friction * 0.7, restitution: P.restitution }));
  const ground = new CANNON.Body({ mass: 0, material: cloth, shape: new CANNON.Plane() }); // normal +z
  world.addBody(ground);

  /** one cylinder shape per kind, axis along z */
  const shapes = /** @type {Record<Kind, CANNON.Cylinder>} */ ({});
  const turn = new CANNON.Quaternion(); turn.setFromEuler(Math.PI / 2, 0, 0); // cylinder axis y → z
  for (const c of COINS) {
    const k = /** @type {Kind} */ (c.id);
    shapes[k] = new CANNON.Cylinder(c.diameterCm / 2, c.diameterCm / 2, THICK[k] + 0.036, P.sides);
  }

  /** @type {Map<string, {body: CANNON.Body, kind: Kind, born: number}>} */
  const bodies = new Map();
  /** @type {Set<string>} */ const slept = new Set();
  let time = 0;

  return {
    world,
    ms: { phys: 0, n: 0 },
    get count() { return bodies.size; },
    ids: () => [...bodies.keys()],
    has: (/** @type {string} */ id) => bodies.has(id),
    /**
     * @param {{id: string, kind: Kind, x: number, y: number, z?: number, vx?: number, vy?: number, vz?: number, spin?: number, tilt?: [number, number], angle?: number}} o
     * @returns {boolean} false when the body limit is reached
     */
    add(o) {
      if (bodies.has(o.id)) return true;
      if (bodies.size >= Math.min(B2.maxBodies, TABLE.maxBodies)) return false;
      const body = new CANNON.Body({
        mass: 1, material: metal, position: new CANNON.Vec3(o.x, o.y, o.z ?? B2.throw.releaseZ),
        linearDamping: P.linearDamping, angularDamping: P.angularDamping,
        sleepSpeedLimit: P.sleepSpeed, sleepTimeLimit: P.sleepTimeS, allowSleep: true,
      });
      body.addShape(shapes[o.kind], new CANNON.Vec3(0, 0, 0), turn);
      body.quaternion.setFromEuler(o.tilt?.[0] ?? 0, o.tilt?.[1] ?? 0, o.angle ?? 0);
      body.velocity.set(o.vx ?? 0, o.vy ?? 0, o.vz ?? 0);
      body.angularVelocity.set((o.tilt?.[1] ?? 0) * 4, -(o.tilt?.[0] ?? 0) * 4, o.spin ?? 0);
      body.addEventListener('sleep', () => { slept.add(o.id); });
      world.addBody(body);
      bodies.set(o.id, { body, kind: o.kind, born: time });
      return true;
    },
    /** @param {string} id */
    remove(id) { const b = bodies.get(id); if (b) { world.removeBody(b.body); bodies.delete(id); slept.delete(id); } },
    /**
     * Advance by `dtMs` (fixed sub-steps). @param {number} dtMs @returns {string[]} ids asleep now (or past their flight time)
     */
    step(dtMs) {
      if (!bodies.size) return [];
      const dt = Math.min(dtMs / 1000, P.step * P.maxSub);
      const t0 = performance.now();
      world.step(P.step, dt, P.maxSub);
      this.ms.phys += performance.now() - t0; this.ms.n++;
      time += dt * 1000;
      const out = [...slept]; slept.clear();
      for (const [id, b] of bodies) {
        if (b.body.position.z < P.floorZ) out.push(id);
        else if (time - b.born > P.maxFlightMs && !out.includes(id)) out.push(id);
      }
      return out;
    },
    /** @param {string} id */
    read(id) {
      const b = bodies.get(id);
      if (!b) return null;
      const p = b.body.position, q = b.body.quaternion, v = b.body.velocity;
      return { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w, speed: Math.hypot(v.x, v.y, v.z), kind: b.kind };
    },
    /** Wake nothing; just forget everything. */
    clear() { for (const id of [...bodies.keys()]) this.remove(id); },
  };
}
