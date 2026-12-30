// Enemy types. Three threat models rather than three reskins:
//
//   shark — a hunter. Fast, wide detection, lethal on contact. Only boost
//           breaks a pursuit. This is the one that kills you.
//   squid — an ambusher. Hangs motionless until you are close, then darts.
//           It does not kill: it grabs and rips air out of your tank. The
//           threat is to your budget, which is why it belongs in the deep
//           levels where the swim home is already long.
//   jelly — a drifting hazard field. Never hunts, never gives up, just is.
//           Brushing one costs air and stalls you. Clusters block routes,
//           so they are an obstacle you route around rather than fight.
import * as THREE from '../vendor/three.module.js';
import { glowTexture } from './textures.js';
import { at, fin, loft, merge, noise, wet } from './reef.js';

export const ENEMY_TYPES = {
  shark: {
    label: 'Shark',
    lethal: true,
    // The hunter shares the diver's plane. Danger is measured ignoring Z in
    // 2.7D, so a shark drifting in depth could bite from what looked like a
    // safe distance; on the plane, what you see is what can reach you.
    planeLocked: true,
    patrolSpeed: 1.9,
    chaseSpeed: 3.2,
    detectRadius: 6.0,
    dangerRadius: 3.4,
    contactRadius: 0.95,
    loseInterestAfter: 2.5,
    turnRate: 2.6,
    verticalBias: 0.8,
    closeCallDwell: 0.45,
    plot: '#ff4d5e',
  },
  squid: {
    label: 'Squid',
    lethal: false,
    oxygenBite: 16,           // per grab
    biteCooldown: 1.6,
    patrolSpeed: 0.5,         // barely moves until it commits
    chaseSpeed: 3.6,          // but it is quick over the last few metres
    detectRadius: 4.2,
    dangerRadius: 2.8,
    contactRadius: 1.15,
    loseInterestAfter: 1.6,
    turnRate: 3.4,
    verticalBias: 1.0,
    closeCallDwell: 0.45,
    plot: '#c07be8',
  },
  jelly: {
    label: 'Jelly',
    lethal: false,
    oxygenBite: 9,
    biteCooldown: 1.0,
    drifts: true,             // no pursuit at all
    patrolSpeed: 0.45,
    chaseSpeed: 0,
    detectRadius: 0,
    dangerRadius: 2.2,
    contactRadius: 1.25,
    loseInterestAfter: 0,
    turnRate: 1.0,
    verticalBias: 0.6,
    closeCallDwell: 0.6,
    slowFactor: 0.45,         // stings also stall you
    plot: '#7be8d2',
  },
};

const glow = (color, size, opacity) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, transparent: true, opacity, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
};

// Grey above, white below, with a ragged line between, the way a real shark is.
function sharkMesh() {
  const back = new THREE.Color('#4d6473'), belly = new THREE.Color('#eef4f3'), c = new THREE.Color();
  const skin = (x, y, z) => c.copy(belly).lerp(back, Math.min(1, Math.max(0, (y + 0.05 + (noise(x * 5, z * 5) - 0.5) * 0.12) * 14)));
  const dark = '#3f5361';
  const list = [
    [loft([[1.42, 0.012, 0.012, 0.05], [1.36, 0.06, 0.085, 0.045], [1.2, 0.13, 0.17, 0.03], [0.95, 0.23, 0.255, 0.01], [0.6, 0.32, 0.32], [0.2, 0.35, 0.325], [-0.25, 0.29, 0.255, 0.01], [-0.7, 0.18, 0.15, 0.03], [-1.05, 0.09, 0.08, 0.05], [-1.3, 0.055, 0.045, 0.06]], 26), skin],
    [fin([[0.28, 0.28], [0.12, 0.6], [-0.16, 0.86], [-0.2, 0.56], [-0.22, 0.28]], 0.045), dark],
    [fin([[-0.72, 0.17], [-0.82, 0.3], [-0.94, 0.33], [-0.93, 0.13]], 0.025), dark],
    [fin([[-0.66, -0.1], [-0.8, -0.24], [-0.9, -0.24], [-0.88, -0.06]], 0.025), dark],
    // A tall, swept tail
    [fin([[-1.16, 0.06], [-1.45, 0.4], [-1.82, 0.78], [-1.64, 0.34], [-1.55, 0.06], [-1.62, -0.16], [-1.74, -0.42], [-1.42, -0.2]], 0.035), dark],
    [new THREE.SphereGeometry(0.05, 12, 10), '#05080a', at(1.08, 0.1, 0.19)],
    [new THREE.SphereGeometry(0.05, 12, 10), '#05080a', at(1.08, 0.1, -0.19)],
    [new THREE.TorusGeometry(0.15, 0.016, 6, 20, Math.PI), '#5a2a2c', at(1.02, -0.085, 0, Math.PI / 2, 0, -Math.PI / 2, 1, 1.35, 1)],
  ];
  for (const s of [1, -1]) {
    list.push([fin([[0.16, 0], [-0.02, 0.42], [-0.32, 0.88], [-0.26, 0.4], [-0.2, 0]], 0.035), dark, at(0.52, -0.16, s * 0.24, s * 1.98, 0, 0)]);
    list.push([fin([[0.08, 0], [-0.04, 0.2], [-0.18, 0.3], [-0.12, 0]], 0.02), dark, at(-0.5, -0.17, s * 0.11, s * 2.1, 0, 0)]);
    for (let i = 0; i < 5; i++) list.push([new THREE.BoxGeometry(0.012, 0.2 - i * 0.012, 0.02), '#22303a', at(0.78 - i * 0.055, 0.0, s * (0.288 + i * 0.006), s * -0.1, 0, 0.18)]);
  }
  const g = new THREE.Group();
  const m = new THREE.Mesh(merge(list), wet(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 }), { swim: [0.13, 2.3, 5.2, 0.75], rim: 0.12 }));
  m.castShadow = true;
  g.add(m);
  return g;
}

function squidMesh() {
  const spots = (a, b) => { const A = new THREE.Color(a), B = new THREE.Color(b); return (x, y, z) => A.clone().lerp(B, noise(x * 11, y * 11, z * 11) > 0.6 ? 0.85 : 0.1); };
  const skin = spots('#d4576a', '#6d1f4a');
  const list = [
    [loft([[-1.35, 0.01, 0.01], [-1.15, 0.12, 0.13], [-0.7, 0.29, 0.3], [-0.2, 0.36, 0.37], [0.04, 0.33, 0.34], [0.1, 0.24, 0.25]], 22), skin],
    [loft([[0, 0.2, 0.2], [0.16, 0.25, 0.27], [0.34, 0.24, 0.26], [0.5, 0.15, 0.16], [0.56, 0.05, 0.05]], 18), skin],
  ];
  for (const s of [1, -1]) {
    list.push([fin([[-0.52, 0.1], [-0.72, 0.5], [-1.08, 0.56], [-1.3, 0.04], [-1.0, 0]], 0.03), skin, at(0, 0, 0, s * Math.PI / 2, 0, 0)]);
    list.push([new THREE.SphereGeometry(0.105, 14, 12), '#ffe9a8', at(0.3, 0.06, s * 0.235)]);
    list.push([new THREE.SphereGeometry(0.058, 12, 10), '#0b0710', at(0.31, 0.06, s * 0.3, 0, 0, 0, 1.2, 0.6, 1)]);
  }
  const arms = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, long = i % 5 === 0 ? 2.1 : 1.25, y = Math.sin(a), z = Math.cos(a), slices = [];
    for (let k = 0; k <= 9; k++) { const t = k / 9; slices.push([0.44 + t * long, 0.055 * (1 - t * 0.85), 0.055 * (1 - t * 0.85), 0]); }
    const g = loft(slices, 7), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const t = (p.getX(k) - 0.44) / long, d = 0.12 + Math.sin(t * 2.6 + i) * 0.1 * t + t * 0.16; p.setY(k, p.getY(k) + y * d); p.setZ(k, p.getZ(k) + z * d); }
    arms.push([g, skin]);
  }
  const g = new THREE.Group();
  const mat = (o) => wet(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: 0x3a0f2c, emissiveIntensity: 0.5 }), { rim: 0.5, ...o });
  g.add(new THREE.Mesh(merge(list), mat()));
  // Arms trail and curl: the same bend as a swimming body, turned to face forward.
  const limb = new THREE.Mesh(merge(arms), mat());
  limb.userData.limb = true;
  g.userData.limb = limb;
  g.add(limb, glow(0xff7bb0, 2.6, 0.16));
  return g;
}

function jellyMesh() {
  const g = new THREE.Group();
  const soft = (o, w) => wet(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.2, ...o }), { caustic: 0, ...w });
  const profile = [[0.02, 0.6], [0.3, 0.56], [0.55, 0.42], [0.7, 0.2], [0.75, 0], [0.7, -0.12], [0.6, -0.1]].map((p) => new THREE.Vector2(...p));
  const bell = new THREE.LatheGeometry(profile, 40), p = bell.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), low = Math.max(0, 0.2 - p.getY(i)); p.setY(i, p.getY(i) + Math.sin(a * 16) * 0.05 * low * 4); }
  bell.computeVertexNormals();
  g.add(new THREE.Mesh(merge([[bell, (x, y, z) => (Math.sin(Math.atan2(z, x) * 16) > 0.75 ? '#ffd3f0' : '#7ae6ea')]]), soft({ opacity: 0.38, emissive: 0x1d8f96, emissiveIntensity: 0.35 }, { rim: 1.5 })));
  g.add(new THREE.Mesh(merge([0, 1, 2, 3].map((i) => [new THREE.TorusGeometry(0.13, 0.05, 8, 18), '#ff9ad8', at(Math.cos(i * 1.57) * 0.2, 0.2, Math.sin(i * 1.57) * 0.2, Math.PI / 2 - 0.3)])), soft({ opacity: 0.85, emissive: 0xc0408a, emissiveIntensity: 0.8 }, {})));

  // Limbs are built upwards then hung upside down, so `sway` bends the free ends.
  const limbs = [];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, long = 1.5 + noise(i, 2) * 1.5, k = new THREE.CylinderGeometry(0.004, 0.012, long, 4, 8);
    limbs.push([k, '#c9fbff', at(Math.cos(a) * 0.64, long / 2, Math.sin(a) * 0.64)]);
  }
  for (let i = 0; i < 5; i++) {
    const r = new THREE.PlaneGeometry(0.2, 1.5, 4, 22), q = r.attributes.position;
    for (let k = 0; k < q.count; k++) { const y = q.getY(k) + 0.75, u = q.getX(k); q.setXYZ(k, u * (1 - y * 0.5) + Math.sin(y * 13 + i) * 0.035, y, Math.sin(y * 17 + u * 20 + i) * 0.055); }
    r.computeVertexNormals();
    limbs.push([r, '#ffd0ee', at(Math.cos(i * 1.26) * 0.12, 0, Math.sin(i * 1.26) * 0.12, 0, i * 1.26, 0)]);
  }
  const hang = new THREE.Mesh(merge(limbs), soft({ opacity: 0.5, emissive: 0x3fb4c0, emissiveIntensity: 0.5 }, { sway: 1.1 }));
  hang.rotation.x = Math.PI;
  hang.position.y = 0.05;
  g.add(hang, glow(0x7bdcff, 3.6, 0.26));
  return g;
}

const BUILDERS = { shark: sharkMesh, squid: squidMesh, jelly: jellyMesh };

export function enemyMesh(type) {
  return (BUILDERS[type] ?? sharkMesh)();
}

// Per-frame idle animation that has nothing to do with steering.
export function animateEnemy(e, clock) {
  const m = e.mesh;
  if (!m) return;
  if (e.type === 'squid') {
    const limb = m.userData.limb;
    const beat = Math.sin(clock * 3.2 + e.phase);
    limb.scale.set(1 + beat * 0.08, 1 - beat * 0.28, 1 - beat * 0.28);
    limb.rotation.x = Math.sin(clock * 0.9 + e.phase) * 0.35;
    limb.rotation.y = Math.sin(clock * 1.7 + e.phase) * 0.12;
  } else if (e.type === 'jelly') {
    // A slow squeeze: narrow and tall, then wide and flat.
    const beat = Math.sin(clock * 1.6 + e.phase);
    m.scale.set(1 - beat * 0.1, 1 + beat * 0.12, 1 - beat * 0.1);
    m.rotation.z = Math.sin(clock * 0.5 + e.phase) * 0.18;
  }
}
