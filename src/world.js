// Scene construction + per-run level generation.
// Play happens on the XY plane (X across, Y depth). Z is depth-of-field only.
//
// Everything is lit and textured — the textures are drawn procedurally at load
// (see textures.js) because the build may not fetch anything. Geometry is built
// from profiles and lathes rather than primitives so silhouettes read as objects
// rather than as shapes.
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { PARTS } from './parts.js';
import {
  sandTexture, hullTexture, brassTexture, causticsTexture, glowTexture, bubbleTexture,
} from './textures.js';
import { buildBoat } from './boat.js';
import { enemyMesh, ENEMY_TYPES } from './enemies.js';
import { at, boulder, buildReef, fin, loft, merge, noise, wet } from './reef.js';
import { createSea, waterReflections } from './sea.js';

const W = CONFIG.world;
const D = CONFIG.depthFade;

export const PALETTE = {
  // Tuned to sit with the painted UI: saturated cyan at the surface falling to a
  // deep blue rather than to black, so depth still reads without going murky.
  abyss: 0x0b4076,
  deep: 0x12588c,
  water: 0x2384c4,
  shallow: 0x3fb8ea,
  foam: 0x7fd4d9,
  ok: 0x35d6c4,
  signal: 0xffb340,
  danger: 0xff4d5e,
  rock: 0xffffff,        // rocks are textured; tint stays neutral
  rockLit: 0xffd9a0,     // warm flash while a rock is being drilled
  shark: 0x9fb6c0,
  hull: 0xd8e6e4,
  diver: 0xffd782,
};

let TEX = null;
export function loadTextures() {
  if (TEX) return TEX;
  TEX = {
    sand: sandTexture(),
    hull: hullTexture(),
    brass: brassTexture(),
    caustics: causticsTexture(),
    glow: glowTexture(),
    bubble: bubbleTexture(),
  };
  return TEX;
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = !matchMedia('(pointer: coarse)').matches;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

export function createCamera() {
  const cam = new THREE.PerspectiveCamera(CONFIG.camera.fov, 9 / 19.5, 0.1, 220);
  cam.position.set(0, -6, 18);
  return cam;
}

// The scene and its lights are made once. Everything whose size depends on the
// level — bed, light, plants, boulders, shoals — is built by
// buildEnvironment() and rebuilt whenever a level with different dimensions is
// loaded. Without that split, picking a 60m-deep dive would still render the
// 28m one. The dressing itself lives in reef.js.
export function createScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.shallow);
  scene.fog = new THREE.Fog(PALETTE.shallow, D.fogNearSurface, D.fogFarSurface);

  const sun = new THREE.DirectionalLight(0xeafaff, D.sunSurface);
  sun.position.set(6, 40, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 90 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const ambient = new THREE.HemisphereLight(0xc4f0ff, 0x2f7bb0, D.ambientSurface);
  scene.add(ambient);
  scene.environment = waterReflections(renderer);
  scene.environmentIntensity = 0.5;

  return { scene, sun, ambient, sea: createSea(scene) };
}

function disposeDeep(obj) {
  obj.traverse?.((n) => {
    n.geometry?.dispose?.();
    n.dispose?.();
    if (Array.isArray(n.material)) n.material.forEach((m) => m.dispose?.());
    else n.material?.dispose?.();
  });
}

export function buildEnvironment(scene) {
  for (let i = scene.children.length - 1; i >= 0; i--) {
    const c = scene.children[i];
    if (c.userData?.env) { disposeDeep(c); scene.remove(c); }
  }
  const add = (o) => { o.userData.env = true; scene.add(o); return o; };
  return buildReef(scene, add, loadTextures());
}

/* ----------------------------------------------------------------- meshes */

const mat = {
  hull: () => new THREE.MeshStandardMaterial({ map: loadTextures().hull, roughness: 0.55, metalness: 0.15 }),
  paint: (color, rough = 0.5) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.1 }),
  brass: () => new THREE.MeshStandardMaterial({ map: loadTextures().brass, roughness: 0.32, metalness: 0.85, emissive: 0x3a2200, emissiveIntensity: 0.35 }),
  steel: (color = 0xb9c7cc) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.7 }),
  // pickups read at a distance even outside the lamp's reach
  lit: (color, glow = 0.55) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.45, emissive: color, emissiveIntensity: glow }),
  glass: (color = 0x7fe4ff) => new THREE.MeshStandardMaterial({ color, roughness: 0.08, metalness: 0.2, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.75 }),
};

// A diver in a dark suit with bright panels, built lying along +X. The legs hang
// from the hips as `finIndex` groups so the sim can kick them.
function diverMesh() {
  const g = new THREE.Group();
  const cloth = (o) => wet(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, ...o }), { caustic: 0.8 });
  const add = (parent, list, o) => { const m = new THREE.Mesh(merge(list), cloth(o)); m.castShadow = true; parent.add(m); return m; };
  const SUIT = '#27465f', TRIM = '#ff7a2f', PANEL = '#38678a';
  const band = (x, y, z) => (y > -0.05 && y < 0.0 && Math.abs(z) > 0.1 ? TRIM : x > 0.08 && y > 0 ? PANEL : SUIT);

  add(g, [
    [loft([[-0.5, 0.13, 0.17], [-0.36, 0.165, 0.2], [-0.16, 0.155, 0.185], [0.06, 0.19, 0.225], [0.24, 0.2, 0.25], [0.36, 0.15, 0.2], [0.44, 0.085, 0.09], [0.5, 0.08, 0.08]], 20), band],
    // hood and jaw
    [loft([[0.44, 0.07, 0.07], [0.5, 0.13, 0.12, 0.02], [0.6, 0.168, 0.15, 0.04], [0.7, 0.155, 0.14, 0.045], [0.78, 0.09, 0.09, 0.03], [0.81, 0.01, 0.01, 0.02]], 18), SUIT],
    // jacket harness
    [new THREE.TorusGeometry(0.2, 0.028, 8, 24), '#11181f', at(0.14, 0, 0, 0, Math.PI / 2, 0, 1.18, 1, 1)],
    [new THREE.TorusGeometry(0.17, 0.03, 8, 24), '#11181f', at(-0.24, 0, 0, 0, Math.PI / 2, 0, 1.18, 1, 1)],
    [new THREE.BoxGeometry(0.2, 0.09, 0.13), TRIM, at(0.02, -0.19, 0.12)],
    [new THREE.BoxGeometry(0.2, 0.09, 0.13), TRIM, at(0.02, -0.19, -0.12)],
  ]);

  // Air: one tall cylinder, valve and hose.
  add(g, [
    [new THREE.CapsuleGeometry(0.125, 0.5, 8, 20), (x) => (x > 0.14 ? '#e9eef0' : '#ffc02e'), at(-0.1, 0.29, 0, 0, 0, Math.PI / 2)],
    [new THREE.CylinderGeometry(0.045, 0.055, 0.12, 12), '#c8d0d4', at(0.31, 0.29, 0, 0, 0, Math.PI / 2)],
    [new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10), '#20282e', at(0.34, 0.29, 0, Math.PI / 2)],
  ], { metalness: 0.55, roughness: 0.28 });
  const hose = new THREE.CatmullRomCurve3([[0.34, 0.3, 0.06], [0.42, 0.28, 0.2], [0.62, 0.12, 0.22], [0.78, -0.02, 0.12], [0.8, -0.03, 0.03]].map((q) => new THREE.Vector3(...q)));
  add(g, [
    [new THREE.TubeGeometry(hose, 20, 0.02, 8), '#0d1216'],
    [new THREE.CylinderGeometry(0.055, 0.06, 0.07, 16), '#20282e', at(0.82, -0.03, 0, 0, 0, Math.PI / 2)],
    [new THREE.TorusGeometry(0.12, 0.024, 8, 24), TRIM, at(0.745, 0.075, 0, 0, Math.PI / 2, 0, 1.05, 0.72, 1)],
    [new THREE.TorusGeometry(0.158, 0.016, 6, 24), '#0d1216', at(0.66, 0.07, 0, 0, Math.PI / 2, 0, 1, 1, 1)],
  ]);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), new THREE.MeshPhysicalMaterial({ color: 0x1b6f8f, roughness: 0.05, metalness: 0.3, clearcoat: 1, emissive: 0x1a6d86, emissiveIntensity: 0.45 }));
  mask.scale.set(0.42, 0.72, 1.04);
  mask.position.set(0.755, 0.075, 0);
  g.add(mask);

  for (const side of [1, -1]) {
    // One arm reaches ahead with the torch, the other rests by the hip.
    const lead = side === 1;
    const arm = (points, r) => { const c = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))); return new THREE.TubeGeometry(c, 14, r, 10); };
    const path = lead ? [[0.27, -0.04, 0.2], [0.42, -0.2, 0.3], [0.66, -0.25, 0.24], [0.86, -0.2, 0.17]] : [[0.27, -0.04, -0.2], [0.06, -0.2, -0.29], [-0.16, -0.24, -0.27], [-0.36, -0.2, -0.2]];
    const hand = path[3];
    add(g, [
      [arm(path, 0.062), (x) => (lead ? x > 0.7 : x < -0.22) ? '#11181f' : (lead ? x > 0.44 && x < 0.5 : x < 0 && x > -0.06) ? TRIM : SUIT],
      [new THREE.SphereGeometry(0.082, 12, 10), SUIT, at(0.27, -0.04, side * 0.2)],
      [new THREE.SphereGeometry(0.07, 12, 10), '#11181f', at(hand[0], hand[1], hand[2], 0, 0, 0, 1.2, 0.85, 0.9)],
    ]);

    const leg = new THREE.Group();
    leg.position.set(-0.46, -0.02, side * 0.1);
    leg.userData.finIndex = lead ? 0 : 1;
    add(leg, [
      [loft([[0.04, 0.1, 0.095], [-0.14, 0.108, 0.1], [-0.34, 0.078, 0.076, -0.01], [-0.42, 0.074, 0.072, -0.012], [-0.54, 0.08, 0.074, 0], [-0.76, 0.046, 0.046, 0.012]], 14), (x) => (x > -0.42 && x < -0.34 ? TRIM : SUIT)],
      [loft([[-0.7, 0.055, 0.055, 0.01], [-0.8, 0.07, 0.066, 0], [-0.92, 0.05, 0.075, -0.012]], 12), '#11181f'],
    ]);
    const blade = add(leg, [
      [fin([[0, -0.07], [-0.32, -0.13], [-0.62, -0.17], [-0.6, 0], [-0.62, 0.17], [-0.32, 0.13], [0, 0.07]], 0.022), (x) => (x < -0.5 ? '#ffd23e' : '#ff7a2f'), at(0, 0, 0, Math.PI / 2, 0, 0)],
      [new THREE.CylinderGeometry(0.012, 0.018, 0.5, 6), '#c24d12', at(-0.26, 0.02, 0.09, 0, 0, Math.PI / 2)],
      [new THREE.CylinderGeometry(0.012, 0.018, 0.5, 6), '#c24d12', at(-0.26, 0.02, -0.09, 0, 0, Math.PI / 2)],
    ]);
    blade.position.set(-0.9, -0.01, 0);
    leg.userData.blade = blade;
    g.add(leg);
  }

  add(g, [[new THREE.CylinderGeometry(0.042, 0.055, 0.2, 14), '#252d33', at(0.96, -0.2, 0.17, 0, 0, -Math.PI / 2)]], { metalness: 0.6, roughness: 0.3 });
  const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.046, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false }));
  bulb.position.set(1.065, -0.2, 0.17);
  bulb.rotation.y = Math.PI / 2;
  g.add(bulb);
  return g;
}

// Each part gets a distinct silhouette so it is identifiable on the seabed and
// in the checklist without reading a label.
function partMesh(id) {
  const g = new THREE.Group();
  const brass = mat.brass();
  switch (id) {
    case 'propeller': {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 12), brass);
      hub.rotation.x = Math.PI / 2;
      g.add(hub);
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.16, 0.52, 6), brass);
        const a = (i / 4) * Math.PI * 2;
        blade.position.set(Math.cos(a) * 0.28, Math.sin(a) * 0.28, 0);
        blade.rotation.z = a - Math.PI / 2;
        blade.rotation.y = 0.5;
        g.add(blade);
      }
      break;
    }
    case 'rudder': {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.09), brass);
      blade.geometry.translate(0.1, -0.05, 0);
      g.add(blade);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.85, 10), brass);
      post.position.set(-0.18, 0.05, 0);
      g.add(post);
      const tiller = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.07), brass);
      tiller.position.set(0.0, 0.46, 0);
      g.add(tiller);
      break;
    }
    case 'hull': {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.09), brass);
      g.add(plate);
      for (const [x, y] of [[-0.28, 0.2], [0.28, 0.2], [-0.28, -0.2], [0.28, -0.2]]) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), mat.steel(0xe4d3a4));
        rivet.position.set(x, y, 0.06);
        g.add(rivet);
      }
      break;
    }
    case 'fuel': {
      const pipe = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.075, 8, 20, Math.PI * 1.5), brass);
      g.add(pipe);
      for (const a of [0, Math.PI * 1.5]) {
        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10), mat.steel(0xd8c08a));
        flange.position.set(Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0);
        flange.rotation.z = a;
        g.add(flange);
      }
      break;
    }
    default: {   // radio
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 0.28), brass);
      g.add(box);
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.03), mat.glass(0x9fffe4));
      face.position.set(0, 0.05, 0.16);
      g.add(face);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6), mat.steel());
      ant.position.set(0.22, 0.45, 0);
      ant.rotation.z = -0.2;
      g.add(ant);
      for (const x of [-0.14, 0.0]) {
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), mat.steel(0x30454d));
        knob.rotation.x = Math.PI / 2;
        knob.position.set(x, -0.13, 0.16);
        g.add(knob);
      }
    }
  }
  // A soft glow so a dropped part is still findable in a dark pocket. A sprite,
  // so it faces the camera from any angle now that the world is 3D.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: loadTextures().glow, color: 0xffa825, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.34, depthWrite: false,
  }));
  halo.scale.set(2.0, 2.0, 1);
  g.add(halo);
  return g;
}

// A boulder worth drilling: paler than the scenery, crusted with barnacles, with
// blue crystal showing through so it can be told apart at a glance.
function rockMesh(seedIndex = 0) {
  const g = boulder(seedIndex + 20, 7, 1.15);
  const pale = new THREE.Color('#a59a86'), dark = new THREE.Color('#5d564c'), c = new THREE.Color();
  const p = g.attributes.position, n = g.attributes.normal, bits = [], gems = [];
  for (let i = 0; i < p.count; i += 7) {
    const h = noise(i * 0.37, seedIndex, 3), k = noise(i * 0.91, seedIndex, 8);
    if (h < 0.8 && k < 0.9) continue;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)), q, new THREE.Vector3(1, 1, 1));
    if (k > 0.9) { if (gems.length < 9) gems.push([new THREE.ConeGeometry(0.075, 0.34 + h * 0.2, 5), '#8ff2ff', m]); }
    else if (bits.length < 34) bits.push([new THREE.CylinderGeometry(0.025, 0.055, 0.06, 7), '#e8dfcc', m]);
  }
  const body = merge([[g, (x, y, z) => c.copy(dark).lerp(pale, noise(x * 2.6 + seedIndex, y * 2.6, z * 2.6))], ...bits]);
  const m = new THREE.Mesh(body, wet(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { grain: 0.9 }));
  m.castShadow = m.receiveShadow = true;
  if (gems.length) m.add(new THREE.Mesh(merge(gems), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.1, emissive: 0x2fb9dc, emissiveIntensity: 0.75, flatShading: true })));
  m.rotation.set(seedIndex * 0.7, seedIndex * 1.9, seedIndex * 0.4);
  return m;
}

function tankMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.42, 6, 12), mat.lit(0x2fbfae, 0.5));
  g.add(body);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.13, 10), mat.steel(0xd8b25c));
  collar.position.y = 0.34;
  g.add(collar);
  for (const y of [0.12, -0.12]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 6, 16), mat.steel(0x0f2b33));
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    g.add(band);
  }
  return g;
}

function finsMesh() {
  const g = new THREE.Group(), list = [];
  for (const s of [1, -1]) {
    const m = (x, y, z, rz = 0) => at(s * 0.19, 0, s * 0.06, 0, 0, s * -0.16).multiply(at(x, y, z, 0, 0, rz));
    list.push([fin([[-0.09, 0.05], [-0.16, 0.4], [-0.19, 0.68], [0, 0.63], [0.19, 0.68], [0.16, 0.4], [0.09, 0.05]], 0.04), (x, y) => (y > 0.5 ? '#ffe27a' : '#3f8cff'), m(0, 0, 0)]);
    list.push([new THREE.CapsuleGeometry(0.1, 0.16, 6, 14), '#1a2c48', m(0, -0.08, 0.03)]);
    for (const k of [-0.1, 0.1]) list.push([new THREE.CylinderGeometry(0.014, 0.02, 0.5, 8), '#9cc6ff', m(k, 0.32, 0.03, k * -0.9)]);
  }
  g.add(new THREE.Mesh(merge(list), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0x2a63c8, emissiveIntensity: 0.35 })));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: loadTextures().glow, color: 0x5fa0ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.28, depthWrite: false }));
  halo.scale.set(1.8, 1.8, 1);
  halo.position.y = 0.2;
  g.add(halo);
  return g;
}

function floodlightMesh() {
  const g = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 12), mat.lit(0x5d768a, 0.25));
  housing.rotation.z = Math.PI / 2;
  g.add(housing);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.19, 14), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  lens.rotation.y = Math.PI / 2;
  lens.position.x = 0.16;
  g.add(lens);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: loadTextures().glow, color: 0xffe89a, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.45, depthWrite: false,
  }));
  glow.scale.set(1.6, 1.6, 1);
  g.add(glow);
  return g;
}

// A surveyed anchor point: a ring on the bed with a pulsing marker. Once a
// beacon is planted the mast rises and the colour flips to confirmed.
function anchorMesh() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.09, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x2f8fb0, roughness: 0.5, metalness: 0.3,
      emissive: 0x1c6a86, emissiveIntensity: 0.9 })
  );
  ring.rotation.x = -Math.PI / 2;
  g.add(ring);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.45, 8), mat.steel(0xcfe2e6));
    stud.position.set(Math.cos(a) * 1.0, 0.22, Math.sin(a) * 1.0);
    g.add(stud);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.9, 8), mat.steel(0xe6f2f0));
  mast.position.y = 0.95;
  mast.visible = false;
  mast.userData.mast = true;
  g.add(mast);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x9ffff0, fog: false }));
  lamp.position.y = 1.95;
  lamp.visible = false;
  lamp.userData.mast = true;
  g.add(lamp);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: loadTextures().glow, color: 0x6fd8ff, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.3, depthWrite: false,
  }));
  halo.scale.set(3.0, 3.0, 1);
  halo.position.y = 0.6;
  halo.userData.halo = true;
  g.add(halo);
  return g;
}

// Cargo: heavy, strapped, and deliberately unglamorous.
function crateMesh() {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.0, 1.05),
    new THREE.MeshStandardMaterial({ map: loadTextures().hull, color: 0xb08a4a, roughness: 0.85, metalness: 0.1 }));
  g.add(box);
  const strap = () => new THREE.MeshStandardMaterial({ color: 0x2a3238, roughness: 0.8 });
  for (const x of [-0.35, 0.35]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.04, 1.09), strap());
    s.position.x = x;
    g.add(s);
  }
  const lug = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 6, 14), mat.steel(0xd8e2e4));
  lug.position.y = 0.56;
  lug.rotation.x = Math.PI / 2;
  g.add(lug);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: loadTextures().glow, color: 0xffb340, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.26, depthWrite: false,
  }));
  halo.scale.set(2.4, 2.4, 1);
  g.add(halo);
  return g;
}

export const MESHES = {
  anchor: anchorMesh,
  crate: crateMesh,
  boat: buildBoat,
  diver: diverMesh,
  enemy: enemyMesh,
  part: partMesh,
  rock: rockMesh,
  tank: tankMesh,
  fins: finsMesh,
  light: floodlightMesh,
};

// The diver's lamp — a real light, so swimming into a dark pocket actually
// reveals what is in it. Floodlight pickups widen its reach.
export function makeDiverLamp() {
  const light = new THREE.PointLight(0xffe6b0, 9, 11, 1.6);
  light.position.set(1.25, 0.05, 0.75);

  // The torch itself: a beam you can see, and the pool of light it throws.
  const spot = new THREE.SpotLight(0xfff0cc, 60, 17, 0.42, 0.7, 1.5);
  spot.position.set(-0.2, -0.25, -0.58);
  spot.target.position.set(8, -1.2, -1.6);
  light.add(spot, spot.target);
  const cone = new THREE.ConeGeometry(1.55, 6.5, 28, 1, true);
  cone.translate(0, -3.25, 0);
  cone.rotateZ(Math.PI / 2);
  const beam = new THREE.Mesh(cone, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { power: { value: 0.3 } },
    vertexShader: 'varying float k; varying vec3 n,v; void main(){ k=position.x/6.5; vec4 p=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=normalize(-p.xyz); gl_Position=projectionMatrix*p; }',
    fragmentShader: 'uniform float power; varying float k; varying vec3 n,v; void main(){ float e=pow(abs(dot(normalize(n),normalize(v))),1.6); gl_FragColor=vec4(1.,.93,.76,e*pow(1.-k,1.8)*power); }',
  }));
  beam.position.set(-0.18, -0.25, -0.58);
  beam.rotation.z = -0.1;
  light.add(beam);
  light.userData.beam = beam.material.uniforms.power;
  light.userData.spot = spot;
  return light;
}

/* ------------------------------------------------------------- generation */

// Every run reshuffles the seabed. Three of the five parts are sealed inside
// rocks so the player has to spend air drilling, not just swimming.
export function generateLevel(rng, scenery = []) {
  const P = CONFIG.play;
  const sx = W.halfWidth - 2.0, sz = W.halfDepth - 2.0;
  // In 2.7D everything the player has to reach sits in a shallow band around the
  // play plane; the rest of the volume is there to be looked at and swum through.
  const spot = (minUp, maxUp) => ({
    x: rng.range(-sx, sx),
    y: rng.range(W.seabedY + minUp, W.seabedY + maxUp),
    z: P.planar ? P.planeZ + rng.range(-P.bandZ, 0.4) : rng.range(-sz, sz),
  });
  const inScenery = (p, pad) => scenery.some((c) => Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) < c.r + pad);
  const clearOfBoat = (minUp, maxUp, pad = 1.6) => {
    let p = spot(minUp, maxUp), guard = 0;
    while (guard++ < 60 && (Math.hypot(p.x - W.boatX, p.z - W.boatZ) < 4.0 || inScenery(p, pad))) {
      p = spot(minUp, maxUp);
    }
    return p;
  };

  // Which of the five parts this level asks for, and in what order.
  const order = PARTS.map((p) => p.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const wanted = Math.max(1, Math.min(PARTS.length, CONFIG.parts?.count ?? PARTS.length));
  const activeParts = order.slice(0, wanted);
  const sealedCount = Math.min(CONFIG.spawn.partsInRocks, wanted);
  const sealed = activeParts.slice(0, sealedCount);
  const loose = activeParts.slice(sealedCount);

  const rocks = [];
  for (let i = 0; i < CONFIG.spawn.rocks; i++) {
    const p = clearOfBoat(0.5, 2.4, 2.2);  // boulders rest on the bed, clear of scenery
    rocks.push({ ...p, opened: false, part: sealed[i] ?? null, yieldsTank: !sealed[i], shape: i });
  }

  // Rocks are solid, so nothing may spawn inside one.
  const band = Math.max(4, Math.abs(W.seabedY) * 0.6);
  const clearOfRocks = () => {
    let p = clearOfBoat(0.9, band), guard = 0;
    while (guard++ < 40 && rocks.some((r) => Math.hypot(r.x - p.x, r.y - p.y, r.z - p.z) < 2.6)) {
      p = clearOfBoat(0.9, band);
    }
    return p;
  };

  // Only a salvage dive scatters boat parts. The other objectives leave the
  // rocks as air pockets and put their own targets on the bed.
  const salvage = (CONFIG.objectiveKind ?? 'salvage') === 'salvage';
  if (!salvage) for (const r of rocks) { r.part = null; r.yieldsTank = true; }
  const parts = salvage ? loose.map((id) => ({ ...clearOfRocks(), id, taken: false })) : [];

  const pickups = [];
  const add = (kind, n) => { for (let i = 0; i < n; i++) pickups.push({ ...clearOfRocks(), kind, taken: false }); };
  add('tank', CONFIG.spawn.tanks);
  add('fins', CONFIG.spawn.fins);
  add('light', CONFIG.spawn.floodlights);

  // Enemies, spread one per depth band so the column is never empty or stacked.
  const roster = [];
  for (const entry of (CONFIG.enemies ?? [{ type: 'shark', count: 2 }])) {
    for (let i = 0; i < entry.count; i++) roster.push(entry.type);
  }
  const enemies = [];
  const top = W.surfaceY - 4, bot = W.seabedY + 3;
  const slice = (top - bot) / Math.max(1, roster.length);
  roster.forEach((type, i) => {
    const spec = ENEMY_TYPES[type] ?? ENEMY_TYPES.shark;
    const laneY = rng.range(bot + slice * i, bot + slice * (i + 1));
    const heading = rng.range(0, Math.PI * 2);
    enemies.push({
      type, spec,
      x: rng.range(-sx, sx), y: laneY,
      z: P.planar
        ? (spec.planeLocked ? P.planeZ : P.planeZ + rng.range(-P.enemyBandZ, P.enemyBandZ))
        : rng.range(-sz, sz),
      laneY,
      vx: Math.cos(heading) * spec.patrolSpeed,
      vy: 0,
      vz: Math.sin(heading) * spec.patrolSpeed,
      heading,
      chaseTimer: 0,
      dwell: 0,
      banked: false,
      biteTimer: 0,
      phase: rng.range(0, Math.PI * 2),
    });
  });

  const anchors = [];
  const crates = [];
  // Anchors and crates have to clear the boulders as well as the scenery, and
  // each other. Without the rock check one could land inside a boulder, where
  // the diver's own collision keeps them permanently out of reach — a
  // seed-dependent unwinnable run.
  const clearTarget = (minUp, maxUp, placed) => {
    let p = clearOfBoat(minUp, maxUp, 2.4), guard = 0;
    const bad = (q) => rocks.some((r) => Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z) < 3.0)
      || placed.some((o) => Math.hypot(o.x - q.x, o.y - q.y, o.z - q.z) < 3.5);
    while (guard++ < 60 && bad(p)) p = clearOfBoat(minUp, maxUp, 2.4);
    return p;
  };

  if (CONFIG.objectiveKind === 'beacon') {
    for (let i = 0; i < wanted; i++) {
      anchors.push({ ...clearTarget(0.4, 0.9, anchors), planted: false });
    }
  } else if (CONFIG.objectiveKind === 'haul') {
    for (let i = 0; i < wanted; i++) {
      crates.push({ ...clearTarget(0.7, 1.4, crates), taken: false, delivered: false });
    }
  }

  return { rocks, parts, pickups, enemies, activeParts, anchors, crates,
           objective: CONFIG.objectiveKind ?? 'salvage' };
}
