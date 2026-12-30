// The look of the underwater world: materials that carry moving water light, and
// the reef, kelp forest and vent field that dress each biome. Nothing in here
// decides a rule. Play still reads CONFIG, and boulders still collide as the
// spheres buildReef() hands back.
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

/** Shared by every material, so one write per frame moves the whole sea. */
export const water = {
  time: { value: 0 },
  light: { value: 1 },        // strength of the light ripples on surfaces
  caustics: { value: null },
};

const NOISE = /* glsl */ `
float rfH(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float rfN(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(rfH(i),rfH(i+vec3(1,0,0)),f.x),mix(rfH(i+vec3(0,1,0)),rfH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rfH(i+vec3(0,0,1)),rfH(i+vec3(1,0,1)),f.x),mix(rfH(i+vec3(0,1,1)),rfH(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

const f = (n) => Number(n).toFixed(4);

/**
 * Put a lit material under water.
 *   sway  bends things rooted at y = 0, more towards the tip
 *   swim  [amount, waves per metre, speed, how far forward the bend starts]
 *   grain roughens and mottles, for rock
 *   rim   glows at the edges, for soft bodies
 *   lava  glowing cracks
 */
export function wet(mat, { sway = 0, swim = null, grain = 0, rim = 0, lava = 0, caustic = 1 } = {}) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.rfTime = water.time;
    s.uniforms.rfLight = water.light;
    s.uniforms.rfCaustics = water.caustics;
    let move = '';
    if (sway) move += `
      { vec3 o=vec3(0.);
      #ifdef USE_INSTANCING
        o=instanceMatrix[3].xyz;
      #endif
      float h=max(position.y,0.), ph=o.x*.31+o.z*.47, b=${f(sway)}*h*h/(h+5.);
      transformed.x+=(sin(rfTime*.8+ph+h*.22)*.6+sin(rfTime*.37+ph*1.7)*.5)*b;
      transformed.z+=cos(rfTime*.6+ph+h*.18)*.35*b; }`;
    if (swim) move += `
      { float ph=0.;
      #ifdef USE_INSTANCING
        ph=instanceMatrix[3].y*5.+float(gl_InstanceID);
      #endif
      float k=max(${f(swim[3])}-position.x,0.);
      transformed.z+=sin(rfTime*${f(swim[2])}+position.x*${f(swim[1])}+ph)*k*${f(swim[0])}; }`;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float rfTime; varying vec3 rfW; varying vec3 rfL;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${move}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 w=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          w=instanceMatrix*w;
        #endif
        rfW=(modelMatrix*w).xyz; rfL=position; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float rfTime, rfLight; uniform sampler2D rfCaustics; varying vec3 rfW; varying vec3 rfL; ${grain ? 'uniform mat3 normalMatrix;' : ''}${NOISE}
        float rfB(vec3 p){ return rfN(p*2.3)*.6+rfN(p*6.1)*.28+rfN(p*13.)*.12; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${grain ? `float rfG=rfB(rfL); diffuseColor.rgb*=mix(1.,.45+rfG*1.1,${f(grain)});` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${grain ? `{ vec2 e=vec2(.03,0.); vec3 g=vec3(rfB(rfL+e.xyy)-rfG,rfB(rfL+e.yxy)-rfG,rfB(rfL+e.yyx)-rfG)/e.x;
          g=normalMatrix*g; normal=normalize(normal-(g-normal*dot(g,normal))*.3*${f(grain)}); }` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${rim ? `totalEmissiveRadiance+=diffuseColor.rgb*pow(1.-abs(dot(normalize(vViewPosition),normal)),2.2)*${f(rim)};` : ''}
        ${lava ? `{ float a=abs(rfN(rfW*.55)*2.-1.), b=abs(rfN(rfW*1.7+9.)*2.-1.);
          float c=smoothstep(.05,.0,a)*smoothstep(.5,.05,b)+smoothstep(.018,0.,a)*.35;
          totalEmissiveRadiance+=vec3(1.,.17,.025)*c*${f(lava)}*(.75+.25*sin(rfTime*1.3+rfW.x*.7+rfW.z))*exp(-pow(length(vViewPosition)/20.,2.)); }` : ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${caustic ? `{ vec2 q=rfW.xz+rfW.y*.22; float a=texture2D(rfCaustics,q*.16+rfTime*vec2(.021,.013)).g, b=texture2D(rfCaustics,q*.133-rfTime*vec2(.017,.019)+.37).g;
          float up=clamp(inverseTransformDirection(normal,viewMatrix).y*.75+.35,0.,1.);
          reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.8,1.,.95)*(min(a,b)*1.7+a*b*2.6)*up*rfLight*${f(caustic)}; }` : ''}`);
  };
  mat.customProgramCacheKey = () => `wet:${sway}:${swim}:${grain}:${rim}:${lava}:${caustic}`;
  return mat;
}

/* --------------------------------------------------------------- geometry */

const fract = (x) => x - Math.floor(x);
const hash = (x, y, z) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));

export function noise(x, y, z = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = ease(x - X), v = ease(y - Y), w = ease(z - Z);
  const at = (i, j, k) => hash(X + i, Y + j, Z + k);
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
}

/** Join [geometry, colour | (x,y,z,nx,ny,nz) => colour, matrix?] into one coloured geometry. */
export function merge(list) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [src, color, matrix] of list) {
    const g = src.index ? src.toNonIndexed() : src;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      c.set(typeof color === 'function' ? color(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)) : color);
      col.push(c.r, c.g, c.b);
    }
    g.dispose(); src.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** A body drawn as a run of oval slices along X: [x, height, width, lift]. */
export function loft(slices, round = 16) {
  const pos = [], idx = [];
  for (const [x, h, w, y = 0] of slices) {
    for (let i = 0; i < round; i++) {
      const a = (i / round) * Math.PI * 2;
      pos.push(x, y + Math.sin(a) * h, Math.cos(a) * w);
    }
  }
  for (let s = 0; s < slices.length - 1; s++) {
    for (let i = 0; i < round; i++) {
      const a = s * round + i, b = s * round + ((i + 1) % round);
      idx.push(a, b, a + round, b, b + round, a + round);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(slices[0][0] < slices[slices.length - 1][0] ? idx.reverse() : idx);
  g.computeVertexNormals();
  return g;
}

/** A thin fin cut from an outline in the XY plane. */
export function fin(points, thick = 0.04) {
  const s = new THREE.Shape();
  s.moveTo(points[0][0], points[0][1]);
  s.splineThru(points.slice(1).map((p) => new THREE.Vector2(p[0], p[1])));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.4, bevelSize: thick * 0.4, bevelSegments: 1, curveSegments: 8 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/** A weathered boulder about one metre across. Faces share normals, so it never tears. */
export function boulder(seed, detail = 7, rough = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  const sx = 0.92 + hash(seed, 1, 0) * 0.2, sy = 0.78 + hash(seed, 2, 0) * 0.2;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = noise(v.x * 1.3 + seed * 7, v.y * 1.3, v.z * 1.3 + 4) - 0.5;
    const b = Math.abs(noise(v.x * 2.7 + seed * 3, v.y * 2.7 + 5, v.z * 2.7) - 0.5) * 2;
    const c = noise(v.x * 6.5, v.y * 6.5 + seed, v.z * 6.5) - 0.5;
    v.multiplyScalar(1 + (a * 0.55 - (1 - b) ** 4 * 0.16 + c * 0.09) * rough);
    p.setXYZ(i, v.x * sx, v.y * sy, v.z);
  }
  return shareNormals(g);
}

function shareNormals(g) {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, sums = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e3)},${Math.round(p.getY(i) * 1e3)},${Math.round(p.getZ(i) * 1e3)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), s = sums.get(k) ?? sums.set(k, new THREE.Vector3()).get(k);
    s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i);
  }
  for (const s of sums.values()) s.normalize();
  for (let i = 0; i < p.count; i++) { const s = sums.get(key(i)); n.setXYZ(i, s.x, s.y, s.z); }
  return g;
}

const tube = (points, r0, r1, seg = 8, round = 6) => {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, round);
  const p = g.attributes.position, c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = mix(r0, r1, i / seg);
    for (let j = 0; j <= round; j++) {
      const k = i * (round + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  return g;
};

/* ------------------------------------------------------------------ plants */

const shade = (a, b, h) => { const A = new THREE.Color(a), B = new THREE.Color(b); return (x, y) => A.clone().lerp(B, Math.min(1, Math.max(0, y / h))); };

function kelpGeometry(height, seed) {
  const list = [[tube([[0, 0, 0], [0.15, height * 0.35, 0.05], [-0.1, height * 0.7, 0], [0.1, height, 0]], 0.055, 0.02, 16, 5), shade('#5a5a1e', '#a8a83a', height)]];
  const leaves = Math.round(height * 3.6);
  for (let i = 0; i < leaves; i++) {
    const t = (i + 0.7) / leaves, y = t * height * 0.98 + 0.25;
    const len = mix(1.35, 0.7, t) * (0.75 + hash(seed, i, 1) * 0.5), wide = len * 0.13;
    const g = new THREE.PlaneGeometry(len, wide * 2, 6, 2), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const u = p.getX(k) / len + 0.5, v = p.getY(k) / wide;
      const w = Math.sin(Math.min(1, u * 1.08 + 0.04) * Math.PI) ** 0.65;
      p.setXYZ(k, u * len, v * wide * w * 0.95 + u * len * 0.5 - u * u * len * 0.42, Math.abs(v) * wide * 0.4 * w + Math.sin(u * 9 + seed) * 0.03);
    }
    g.computeVertexNormals();
    list.push([g, shade('#3e5b1c', '#a7b43c', height * 1.05), at(0, y, 0, 0, i * 2.4 + hash(seed, i, 2), 0)]);
    if (i % 3 === 0) list.push([new THREE.SphereGeometry(0.07, 7, 6), '#b8b04a', at(0.06, y, 0)]);
  }
  return merge(list);
}

function grassGeometry() {
  const list = [];
  for (let i = 0; i < 6; i++) {
    const h = 0.45 + hash(i, 3, 0) * 0.55, g = new THREE.PlaneGeometry(0.05, h, 1, 4), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k) + h / 2, t = y / h; p.setXYZ(k, p.getX(k) * (1 - t * 0.85), y, t * t * 0.18); }
    g.computeVertexNormals();
    list.push([g, shade('#2d5a35', '#8fc05a', 1), at(Math.cos(i * 1.9) * 0.11, 0, Math.sin(i * 2.3) * 0.11, 0, i * 1.7, 0)]);
  }
  return merge(list);
}

/* ------------------------------------------------------------------- coral */

// Painted near-white towards the tips; each colony is then tinted as a whole.
const TIP = shade('#8d8d8d', '#ffffff', 1);

function branchCoral(seed) {
  const list = [];
  const grow = (x, y, z, dx, dy, dz, len, r, depth) => {
    const ex = x + dx * len, ey = y + dy * len, ez = z + dz * len;
    list.push([tube([[x, y, z], [(x + ex) / 2 + dz * 0.05, (y + ey) / 2, (z + ez) / 2 + dx * 0.05], [ex, ey, ez]], r, r * 0.72, 3, 6), TIP]);
    if (!depth) { list.push([new THREE.SphereGeometry(r * 0.8, 6, 5), '#ffffff', at(ex, ey, ez)]); return; }
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + hash(seed, depth, i) * 2, s = 0.55 + hash(seed, i, depth + 3) * 0.25;
      const nx = dx * 0.6 + Math.cos(a) * s, nz = dz * 0.6 + Math.sin(a) * s, ny = 0.85, l = Math.hypot(nx, ny, nz);
      grow(ex, ey, ez, nx / l, ny / l, nz / l, len * 0.78, r * 0.72, depth - 1);
    }
  };
  grow(0, -0.1, 0, 0, 1, 0, 0.36, 0.085, 3);
  return merge(list);
}

function tubeSponge(seed) {
  const list = [];
  for (let i = 0; i < 7; i++) {
    const h = 0.55 + hash(seed, i, 5) * 0.85, r = 0.1 + hash(seed, i, 6) * 0.07, a = i * 2.4, d = i ? 0.19 + hash(seed, i, 7) * 0.12 : 0;
    const pts = [[r * 0.7, 0], [r * 0.85, h * 0.3], [r, h * 0.7], [r * 1.12, h * 0.95], [r * 1.05, h], [r * 0.8, h * 0.98], [r * 0.6, h * 0.6]].map((p) => new THREE.Vector2(...p));
    list.push([new THREE.LatheGeometry(pts, 12), (x, y, z, nx, ny, nz) => (Math.hypot(x - Math.cos(a) * d, z - Math.sin(a) * d) < r * 0.82 && y > h * 0.55 ? '#4a4a4a' : TIP(x, y / h)), at(Math.cos(a) * d, 0, Math.sin(a) * d, Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16)]);
  }
  return merge(list);
}

function brainCoral() {
  const g = new THREE.SphereGeometry(0.6, 40, 24), p = g.attributes.position, v = new THREE.Vector3();
  const groove = (x, y, z) => Math.abs(Math.sin((noise(x * 3, y * 3, z * 3) + noise(x * 7, y * 7, z * 7) * 0.35) * 24));
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.95 + groove(v.x, v.y, v.z) * 0.06); p.setXYZ(i, v.x, v.y * 0.72 + 0.15, v.z); }
  g.computeVertexNormals();
  return merge([[g, (x, y, z) => new THREE.Color('#7b7b7b').lerp(new THREE.Color('#fff'), groove(x, (y - 0.15) / 0.72, z))]]);
}

function tableCoral(seed) {
  const list = [[tube([[0, -0.1, 0], [0.03, 0.25, 0], [0, 0.5, 0]], 0.13, 0.2, 4, 8), '#8d8d8d']];
  for (let i = 0; i < 3; i++) {
    const R = 0.95 - i * 0.2, g = new THREE.CylinderGeometry(R, R * 0.55, 0.1, 28, 2), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const a = Math.atan2(p.getZ(k), p.getX(k)), w = 1 + Math.sin(a * 5 + seed + i) * 0.08 + Math.sin(a * 11) * 0.03; p.setX(k, p.getX(k) * w); p.setZ(k, p.getZ(k) * w); }
    g.computeVertexNormals();
    list.push([g, (x, y, z) => (Math.hypot(x, z) > R * 0.72 ? '#ffffff' : '#9d9d9d'), at(i * 0.22 - 0.2, 0.42 + i * 0.3, i * 0.12, 0.08, i, 0.06)]);
  }
  return merge(list);
}

function fanCoral(seed) {
  const list = [];
  const grow = (x, y, a, len, r, d) => {
    const ex = x + Math.sin(a) * len, ey = y + Math.cos(a) * len;
    list.push([tube([[x, y, 0], [(x + ex) / 2, (y + ey) / 2, Math.sin(ex * 4) * 0.05], [ex, ey, Math.sin(ex * 3) * 0.08]], r, r * 0.7, 2, 4), TIP]);
    if (d) for (const s of [-1, 0.1, 1]) grow(ex, ey, a * 0.85 + s * (0.42 + hash(seed, d, s) * 0.2), len * 0.76, r * 0.68, d - 1);
  };
  grow(0, -0.05, 0, 0.34, 0.05, 4);
  return merge(list);
}

function anemone(seed) {
  const list = [[new THREE.CylinderGeometry(0.2, 0.26, 0.3, 14), '#8b6a72', at(0, 0.12, 0)]];
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4, d = Math.sqrt(i / 34) * 0.24, o = 0.35 + d * 2.2, h = 0.42 + hash(seed, i, 2) * 0.2;
    const x = Math.cos(a), z = Math.sin(a);
    list.push([tube([[x * d, 0.24, z * d], [x * d * (1 + o * 0.6), 0.24 + h * 0.6, z * d * (1 + o * 0.6)], [x * d * (1 + o * 1.6), 0.24 + h, z * d * (1 + o * 1.6)]], 0.032, 0.02, 4, 5), shade('#9a9a9a', '#ffffff', 0.8)]);
  }
  return merge(list);
}

/* -------------------------------------------------------------- vent field */

function smokerGeometry(seed) {
  const pts = [];
  for (let i = 0; i <= 18; i++) { const t = i / 18; pts.push(new THREE.Vector2(mix(1.15, 0.26, t ** 0.55) * (0.88 + noise(t * 9, seed) * 0.35), t * 4.6)); }
  pts.push(new THREE.Vector2(0.12, 4.45));
  const g = new THREE.LatheGeometry(pts, 26), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const w = 0.74 + noise(Math.cos(a) * 2.2 + seed * 3, y * 0.9, Math.sin(a) * 2.2) * 0.6;
    p.setXYZ(i, x * w + Math.sin(y * 0.8 + seed) * 0.16, y, z * w);
  }
  return merge([[shareNormals(g.toNonIndexed()), (x, y) => (y > 4.1 ? '#e0a070' : y > 3 ? '#6b5548' : '#4a4d58')]]);
}

function tubeWorms(seed) {
  const list = [];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, d = 0.09 * Math.sqrt(i) * 1.25, h = 0.7 + hash(seed, i, 3) * 0.95, lean = 0.2 + d;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, tx = x + Math.cos(a) * lean * 0.5, tz = z + Math.sin(a) * lean * 0.5;
    list.push([tube([[x, -0.1, z], [x * 1.3, h * 0.5, z * 1.3], [tx, h, tz]], 0.045, 0.055, 6, 7), shade('#a59a88', '#f2ecdf', 1.2)]);
    list.push([new THREE.SphereGeometry(0.075, 8, 7), '#d3202a', at(tx, h + 0.1, tz, 0, 0, 0, 1, 2.1, 1)]);
  }
  return merge(list);
}

/* ------------------------------------------------------------------- wreck */

function wreckGeometry() {
  const list = [], wood = (x, y, z) => { const n = noise(x * 1.1, y * 2.6, z * 1.1); return new THREE.Color('#4b3b2c').lerp(new THREE.Color(n > 0.6 ? '#5f8060' : '#8a7455'), n); };
  const half = (u) => Math.sin(Math.min(1, u * 1.12 + 0.05) * Math.PI) ** 0.55 * 2.1;
  // Hull planks, with a section missing so the ribs show through.
  for (const side of [-1, 1]) {
    for (let row = 0; row < 8; row++) {
      for (let i = 0; i < 22; i++) {
        const u = i / 22;
        if (u > 0.4 && u < 0.62 && row > 1 && hash(i, row, side) > 0.18) continue;
        if (hash(i * 3, row, side + 4) > 0.94) continue;
        const u2 = (i + 1.06) / 22, a0 = (row / 8) * 1.45, w = (v) => half(v) * Math.sin(0.25 + a0);
        const x0 = (u - 0.5) * 13, x1 = (u2 - 0.5) * 13, y = 2.6 - Math.cos(0.25 + a0) * 2.6, rise = (v) => (v - 0.5) ** 2 * 3.2;
        const len = Math.hypot(x1 - x0, w(u2) - w(u)), g = new THREE.BoxGeometry(len, 0.36, 0.09);
        list.push([g, wood, at((x0 + x1) / 2, y + rise(u), (side * (w(u) + w(u2))) / 2, side * (0.95 - a0 * 0.6), -Math.atan2(side * (w(u2) - w(u)), x1 - x0), 0)]);
      }
    }
    for (let i = 1; i < 12; i++) {
      const u = i / 12, h = half(u) * 0.95, x = (u - 0.5) * 13, r = (u - 0.5) ** 2 * 3.2;
      list.push([tube([[x, r, 0], [x, 0.5 + r, side * h * 0.6], [x, 1.6 + r, side * h * 0.95], [x, 3.1 + r, side * h]], 0.12, 0.08, 6, 5), wood]);
    }
  }
  list.push([new THREE.BoxGeometry(13, 0.3, 0.3), wood, at(0, 0, 0)]);
  list.push([tube([[-1, 0.4, 0], [-1.6, 4.4, 0.3], [-2.3, 8.2, 0.7]], 0.2, 0.1, 6, 8), wood]);
  list.push([tube([[-3.6, 5.6, -1.6], [-1.9, 5.9, 0.4], [-0.3, 6.1, 2.4]], 0.09, 0.07, 4, 6), wood]);
  for (let i = 0; i < 7; i++) list.push([new THREE.BoxGeometry(0.28, 0.08, 3.2 - i * 0.1), wood, at(2.5 + i * 0.42, 2.7 + i * 0.06, 0, 0, 0.03 * i, 0)]);
  return merge(list);
}

/* -------------------------------------------------------------------- fish */

function fishGeometry(back, side, belly) {
  const paint = (x, y) => (Math.abs(x - 0.1) < 0.035 || Math.abs(x + 0.09) < 0.03 ? back : y > 0.045 ? back : y < -0.05 ? belly : side);
  return merge([
    [loft([[0.27, 0.008, 0.005], [0.22, 0.05, 0.03], [0.12, 0.1, 0.05], [0, 0.115, 0.05], [-0.12, 0.075, 0.032], [-0.22, 0.025, 0.012]], 10), paint],
    [fin([[-0.2, 0], [-0.38, 0.13], [-0.33, 0], [-0.38, -0.13]], 0.008), back],
    [fin([[0.08, 0.1], [-0.06, 0.18], [-0.14, 0.06]], 0.006), back],
    [new THREE.SphereGeometry(0.014, 6, 5), '#0a0f14', at(0.19, 0.02, 0.031)],
    [new THREE.SphereGeometry(0.014, 6, 5), '#0a0f14', at(0.19, 0.02, -0.031)],
  ]);
}

const SHOALS = {
  shelf: [['#3d6fc4', '#ffd23f', '#fff2b8', 46, 1], ['#2f86d6', '#7fe0ff', '#f0fcff', 60, 0.7], ['#ffffff', '#ff8a3c', '#ffb27a', 26, 0.8]],
  trench: [['#6f9a80', '#cfe6bd', '#ffffff', 60, 0.9], ['#a07a35', '#f0c364', '#fff0c4', 34, 1.1]],
  vent: [['#101a2c', '#33547c', '#76e6ff', 34, 0.7]],
};

/* --------------------------------------------------------------- the scene */

const BIOME = {
  shelf: { ground: ['#fff1cf', '#cfd8b8', '#7f9a90'], rock: ['#5f6d70', '#8f8a7a', '#8a5a78'], kelp: 0.16, kelpHeight: 6, grass: 900, coral: 1, light: 1, shafts: 1 },
  trench: { ground: ['#c3bfa6', '#8f967c', '#4f6660'], rock: ['#46564f', '#6d7a58', '#4b6a45'], kelp: 1, kelpHeight: 13, grass: 1200, coral: 0.25, light: 0.62, shafts: 0.75 },
  vent: { ground: ['#4d4f5e', '#363845', '#22242f'], rock: ['#3d404d', '#565565', '#6a4a3c'], kelp: 0, kelpHeight: 0, grass: 0, coral: 0, light: 0.1, shafts: 0.12 },
};
const CORAL_COLOURS = ['#ff6f61', '#ffa24a', '#f25f9c', '#b46bff', '#ffd24f', '#4fd6c4', '#ff8f7a', '#7ea8ff'];

const m4 = new THREE.Matrix4(), tint = new THREE.Color();
function scatter(add, geometry, material, places, shadow = true) {
  if (!places.length) { geometry.dispose(); material.dispose(); return null; }
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach((p, i) => { mesh.setMatrixAt(i, p.m); if (p.c) mesh.setColorAt(i, tint.set(p.c)); });
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return add(mesh);
}

const paint = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, ...o });

export function buildReef(scene, add, tex) {
  water.caustics.value = tex.caustics;
  const W = CONFIG.world, P = CONFIG.play;
  const kind = CONFIG.biome ?? 'shelf', B = BIOME[kind] ?? BIOME.shelf;
  const spanX = W.halfWidth * 2, spanZ = W.halfDepth * 2, depth = Math.abs(W.seabedY);
  const rnd = Math.random, range = (a, b) => a + rnd() * (b - a);
  const lite = matchMedia('(pointer: coarse)').matches;

  // Flat where the diver works, rising into slopes behind and to the sides.
  const ground = (x, z) => {
    const n = noise(x * 0.11 + 9, z * 0.11), d = noise(x * 0.35, z * 0.35 + 3) - 0.5;
    const back = smooth(2.5, 10, -z), wall = smooth(W.halfDepth * 0.95, W.halfDepth * 2.1, -z), side = smooth(W.halfWidth + 2, W.halfWidth * 2.2, Math.abs(x));
    return -0.16 + d * 0.22 + back * (n - 0.35) * 2.2 + Math.min(1, wall * 0.6 + side * 0.5) * Math.min(depth * 0.5, 14) * (0.45 + noise(x * 0.07, z * 0.07 + 20)) * smooth(-10, 2, -z + 4);
  };
  const place = (x, z, s, lift = 0, tilt = 0.15) => m4.clone().compose(
    new THREE.Vector3(x, W.seabedY + ground(x, z) + lift, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(range(-tilt, tilt), rnd() * 6.28, range(-tilt, tilt))),
    new THREE.Vector3(s, s * range(0.85, 1.2), s));

  /* ground */
  const seg = lite ? 90 : 130, geo = new THREE.PlaneGeometry(spanX * 4, spanZ * 4, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, colours = new Float32Array(p.count * 3);
  const [c0, c1, c2] = B.ground.map((c) => new THREE.Color(c)), cc = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), h = ground(x, z);
    p.setY(i, h);
    cc.copy(c0).lerp(c1, smooth(0.35, 0.75, noise(x * 0.22, z * 0.22))).lerp(c2, smooth(1.2, 6, h));
    colours.set([cc.r, cc.g, cc.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const floor = add(new THREE.Mesh(geo, wet(new THREE.MeshStandardMaterial({ map: tex.sand, bumpMap: tex.sand, bumpScale: 2.2, vertexColors: true, roughness: 0.94, metalness: 0 }), { lava: kind === 'vent' ? 2 : 0 })));
  floor.position.y = W.seabedY;
  floor.receiveShadow = true;

  /* boulders: the same spheres as always, now with a face */
  const colliders = [], kinds = [[], [], [], []];
  const sceneryZ = (spread) => (P.planar ? P.planeZ - 3.5 - rnd() * Math.max(6, spread * 0.5) : (rnd() - 0.5) * spread);
  for (let i = 0; i < Math.round((spanX * spanZ) / 36); i++) {
    const s = 1.4 + rnd() * 3.2, x = (rnd() - 0.5) * spanX * 1.15, y = W.seabedY + s * 0.35 - 0.6, z = sceneryZ(spanZ * 1.15);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(range(-0.3, 0.3), rnd() * 6.28, range(-0.3, 0.3)));
    kinds[i % 4].push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)) });
    colliders.push({ x, y, z, r: s * 0.9 });
  }
  const [r0, r1, r2] = B.rock.map((c) => new THREE.Color(c));
  kinds.forEach((list, i) => {
    const g = merge([[boulder(i + 1, lite ? 6 : 9), (x, y, z, nx, ny) => cc.copy(r0).lerp(r1, smooth(0.35, 0.65, noise(x * 2.2 + i, y * 2.2, z * 2.2))).lerp(r2, smooth(0.25, 0.8, ny) * smooth(0.4, 0.6, noise(x * 3.4, y * 3 + 8, z * 3.4)))]]);
    scatter(add, g, wet(paint({ roughness: 0.95 }), { grain: 1, lava: kind === 'vent' ? 0.7 : 0, caustic: 0.6 }), list);
  });

  /* pebbles and shells */
  const pebbles = Array.from({ length: lite ? 120 : 260 }, () => ({ m: place(range(-1, 1) * W.halfWidth * 1.2, range(-14, 5), 0.04 + rnd() ** 3 * 0.15, 0, 1), c: ['#ffffff', '#fff0d8', '#d5e2e6', '#ffd2bd'][Math.floor(rnd() * 4)] }));
  scatter(add, merge([[boulder(9, 2), kind === 'vent' ? '#5a5a68' : '#cfc4b2']]), wet(paint()), pebbles, false);

  /* plants */
  const kelp = Array.from({ length: Math.round((spanX * spanZ * B.kelp) / 13) }, () => ({ m: place(range(-0.62, 0.62) * spanX, sceneryZ(spanZ) + 1.2, range(0.7, 1.15), -0.2, 0.05) }));
  const half = Math.ceil(kelp.length / 2);
  if (B.kelp) [kelp.slice(0, half), kelp.slice(half)].forEach((list, i) => scatter(add, kelpGeometry(B.kelpHeight * (i ? 0.75 : 1), i + 2), wet(paint({ side: THREE.DoubleSide, roughness: 0.55, emissive: 0x1c2a08, emissiveIntensity: 0.55 }), { sway: 0.32 }), list));
  const beds = Array.from({ length: 9 }, () => [range(-1, 1) * W.halfWidth, range(-10, -1.4)]);
  const grass = Array.from({ length: Math.round(B.grass * (lite ? 0.5 : 1)) }, (_, i) => {
    const [x, z] = beds[i % 9], a = rnd() * 6.28, d = Math.sqrt(rnd()) * 2.6;
    return { m: place(x + Math.cos(a) * d * 1.5, Math.min(-0.9, z + Math.sin(a) * d), range(0.6, 1.25), -0.03) };
  });
  scatter(add, grassGeometry(), wet(paint({ side: THREE.DoubleSide, emissive: 0x14260c, emissiveIntensity: 0.6 }), { sway: 0.9 }), grass, false);

  /* coral gathers around the boulders and spills onto the sand */
  if (B.coral) {
    const spots = [];
    const wanted = Math.round((lite ? 90 : 150) * B.coral * (spanX / 30));
    while (spots.length < wanted) {
      const c = colliders[Math.floor(rnd() * colliders.length)], a = range(-0.3, Math.PI + 0.3), d = c.r * range(0.85, 1.7);
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      if (z > -1.9) { spots.push([range(-1, 1) * W.halfWidth, range(-4.5, -2)]); continue; }
      spots.push([x, z]);
    }
    const make = [branchCoral(1), branchCoral(5), tubeSponge(2), brainCoral(), tableCoral(3), fanCoral(4), anemone(6)];
    make.forEach((g, k) => {
      const soft = k === 5 ? 0.5 : k === 6 ? 1.6 : 0;
      const list = spots.filter((_, i) => i % make.length === k).map(([x, z]) => ({ m: place(x, z, range(0.75, 1.7), -0.05), c: CORAL_COLOURS[Math.floor(rnd() * CORAL_COLOURS.length)] }));
      scatter(add, g, wet(paint({ roughness: 0.7 }), { sway: soft, rim: 0.22 }), list);
    });
  }

  /* wreck, set back where nobody can bump into it */
  if (kind !== 'vent') {
    const wreck = add(new THREE.Mesh(wreckGeometry(), wet(paint({ side: THREE.DoubleSide }), { grain: 0.6 })));
    const x = (rnd() < 0.5 ? -1 : 1) * W.halfWidth * 0.45, z = -W.halfDepth * 0.5 - 5.5;
    wreck.position.set(x, W.seabedY + ground(x, z) - 0.7, z);
    wreck.rotation.set(0.16, range(-0.45, 0.45), 0.1);
    wreck.castShadow = wreck.receiveShadow = true;
  }

  /* vents */
  const plumes = [];
  if (kind === 'vent') {
    const smokers = Array.from({ length: 9 }, (_, i) => ({ x: ((i + 0.5) / 9 - 0.5) * spanX * 1.15 + range(-1, 1), z: range(-10, -4.2), s: range(0.75, 1.7) }));
    smokers.forEach((k) => { k.m = place(k.x, k.z, k.s, -0.3, 0.06); k.top = new THREE.Vector3(k.x, W.seabedY + ground(k.x, k.z) + 4.4 * k.s, k.z); });
    [0, 1].forEach((v) => scatter(add, smokerGeometry(v * 5 + 2), wet(paint({ roughness: 1 }), { grain: 0.9, lava: 1.7 }), smokers.filter((_, i) => i % 2 === v)));
    const worms = Array.from({ length: 26 }, (_, i) => { const k = smokers[i % 9], a = rnd() * 6.28; return { m: place(k.x + Math.cos(a) * k.s * range(1.3, 2.4), Math.min(-1.8, k.z + Math.sin(a) * k.s * 2), range(0.8, 1.5)) }; });
    scatter(add, tubeWorms(3), wet(paint({ emissive: 0x40100c, emissiveIntensity: 0.5 }), { sway: 0.5 }), worms);
    const glow = Array.from({ length: 60 }, () => ({ m: place(range(-1, 1) * W.halfWidth * 1.1, range(-9, -1.6), range(0.05, 0.16), 0.05), c: ['#4ff7e4', '#6fa8ff', '#c07bff'][Math.floor(rnd() * 3)] }));
    scatter(add, new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial(), glow, false);
    smokers.forEach((k) => plumes.push(k.top));
    for (const k of [smokers[2], smokers[6]]) { const l = add(new THREE.PointLight(0xff7a33, 26, 13, 1.7)); l.position.set(k.x, W.seabedY + 2.2, k.z + 2.4); }
  }

  /* shoals */
  const shoals = SHOALS[kind].map(([a, b, c, count, size], i) => {
    const n = lite ? Math.round(count * 0.6) : count;
    const mesh = add(new THREE.InstancedMesh(fishGeometry(a, b, c), wet(paint({ roughness: 0.35, metalness: 0.15, emissive: kind === 'vent' ? 0x1a5a78 : 0x000000 }), { swim: [0.32, 9, 11, 0.1] }), n));
    mesh.frustumCulled = false;
    return { mesh, size: size * 1.25, phase: rnd() * 50, y: W.seabedY + depth * [0.22, 0.5, 0.36][i] + 1.5, z: -4.5 - i * 1.8,
      fish: Array.from({ length: n }, () => [range(-2.4, 2.4), range(-1, 1), range(-1.5, 1.5), rnd() * 6.28]) };
  });

  /* drifting specks, one draw instead of hundreds */
  const N = lite ? 260 : 520, pp = new Float32Array(N * 3), pr = new Float32Array(N);
  for (let i = 0; i < N; i++) { pp.set([(rnd() - 0.5) * spanX * 1.3, rnd() * (depth + 1), range(-14, 7)], i * 3); pr[i] = rnd(); }
  const specks = new THREE.BufferGeometry();
  specks.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  specks.setAttribute('r', new THREE.BufferAttribute(pr, 1));
  const motes = add(new THREE.Points(specks, new THREE.ShaderMaterial({
    uniforms: { t: water.time, H: { value: depth }, hot: { value: kind === 'vent' ? 1 : 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float r; uniform float t,H; varying float a,k; void main(){ vec3 p=position; p.y=mod(p.y+t*(.08+r*.22),H); p.x+=sin(t*.4+r*40.)*.5; k=r;
      vec4 v=modelViewMatrix*vec4(p,1.); a=smoothstep(30.,8.,-v.z)*(.25+r*.5)*smoothstep(H,H-3.,p.y); gl_PointSize=min(14.,(18.+r*46.)/-v.z*2.); gl_Position=projectionMatrix*v; }`,
    fragmentShader: `uniform float hot; varying float a,k; void main(){ float d=length(gl_PointCoord-.5)*2.; vec3 c=mix(vec3(.75,.95,1.),vec3(1.,.5,.2),hot*step(.7,k)); gl_FragColor=vec4(c,smoothstep(1.,0.,d)*a*.55); }`,
  })));
  motes.position.y = W.seabedY;
  motes.frustumCulled = false;

  /* smoke from the vents */
  let smoke = null;
  if (plumes.length) {
    const n = plumes.length * 60, a = new Float32Array(n * 3), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const q = plumes[i % plumes.length]; a.set([q.x, q.y, q.z], i * 3); b[i] = rnd(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    g.setAttribute('r', new THREE.BufferAttribute(b, 1));
    smoke = add(new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { t: water.time, px: { value: innerHeight * Math.min(devicePixelRatio, 2) } }, transparent: true, depthWrite: false,
      vertexShader: `attribute float r; uniform float t,px; varying float k,s; void main(){ k=fract(r+t*.11); s=r; vec3 p=position; p.y+=k*7.; p.x+=(sin(r*60.+t*.7)*.5+k*1.2)*k*1.3; p.z+=cos(r*90.)*k*.7;
        vec4 v=modelViewMatrix*vec4(p,1.); gl_PointSize=px*(.25+k*1.7)*.62/-v.z; gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying float k,s; void main(){ vec2 q=gl_PointCoord-.5; float d=length(q)*2.; d+=sin(atan(q.y,q.x)*5.+s*40.)*.08; vec3 c=mix(vec3(.75,.27,.1),vec3(.055,.07,.12),smoothstep(0.,.22,k)); gl_FragColor=vec4(c,smoothstep(1.,.0,d)*.24*smoothstep(1.,.35,k)*smoothstep(0.,.05,k)); }`,
    })));
    smoke.frustumCulled = false;
  }

  /* sunlight falling through the water */
  const rays = { value: B.shafts }, shafts = add(new THREE.Group());
  const rayMaterial = new THREE.ShaderMaterial({
    uniforms: { t: water.time, power: rays }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 u; varying float s; void main(){ u=uv; vec4 w=modelMatrix*vec4(position,1.); s=modelMatrix[3].x; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform float t,power; varying vec2 u; varying float s; void main(){ float x=u.x-.5;
      float b=.5+.5*sin(x*17.+s*3.+t*.35), c=.5+.5*sin(x*41.-t*.5+s), e=smoothstep(.5,.12,abs(x));
      gl_FragColor=vec4(.68,.93,1.,e*(b*b*.6+c*.25)*pow(u.y,1.35)*smoothstep(1.,.86,u.y)*.24*power*(.8+.2*sin(t*.4+s))); }`,
  });
  const long = Math.min(depth + 4, 34);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(range(3.5, 8), long), rayMaterial);
    m.position.set(((i + 0.5) / 9 - 0.5) * spanX * 1.4 + range(-1.5, 1.5), W.surfaceY - long / 2 - 0.4, range(-12, -1.5));
    m.rotation.z = -0.2 + range(-0.05, 0.05);
    shafts.add(m);
  }

  const q = new THREE.Quaternion(), eul = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  return {
    colliders,
    /** `late` is how close the storm is, 0 to 1. `murk` is how deep and dark it is here. */
    update(clock, late, murk) {
      water.time.value = clock;
      water.light.value = B.light * mix(1.15, 0.6, murk) * (1 - late * 0.6);
      rays.value = B.shafts * mix(1.15, 0.75, murk) * (1 - late * 0.75);
      for (const s of shoals) {
        const a = clock * 0.16 + s.phase, reach = W.halfWidth * 0.95;
        s.fish.forEach(([x, y, z, k], i) => {
          const lag = a - x * 0.035, dir = Math.cos(lag);
          v.set(Math.sin(lag) * reach + Math.sin(clock * 0.7 + k) * 0.25, s.y + y + Math.sin(lag * 2.3 + z) * 1.1, s.z + z + Math.cos(lag * 1.6) * 1.6);
          eul.set(0, Math.acos(Math.max(-1, Math.min(1, dir * 1.4))), Math.cos(lag * 2.3 + z) * 0.16);
          s.mesh.setMatrixAt(i, m4.compose(v, q.setFromEuler(eul), sc.setScalar(s.size * (0.8 + (k % 1) * 0.4))));
        });
        s.mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
