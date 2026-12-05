// The home: geometry, materials, sunrise lighting and the view outside.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Read off Everly's sketch, a top view with east on the left of the page (so the
// top of the page is south). Plan coordinates, in metres: x runs west from the
// east wall (0 to 9.4), z runs north from the south wall (0 to 13.6). Everything
// is built in these, inside a group shifted so the home sits on the world origin.
//   top of the page (south) : living room, kitchen and dining, one open space
//   middle left             : the main bedroom; a short hallway beside the
//                             "not in" block joins it to the living room
//   middle right            : the big bathroom: vanity, toilet room, shower, two walk-in closets
//   bottom right (north)    : the kids' room, through a little hall from door 5
// The "not in" and "not" blocks are left out: open air, like a courtyard.
const H = 2.7, T = 0.12, DOOR_H = 2.1, Y0 = 0.85, Y1 = 2.25;
const XE = 9.4, ZK = 13.6;                 // the west wall; the kids' room's north wall
const XB = 5.0;                            // bedroom | bathroom, hallway | dining, hall | kids' room
const XH = 3.75, ZL = 4.0, ZM = 5.4;       // hallway's east wall; living room's north wall; bedroom's south wall
const ZN = 10.0, XH2 = 3.8, ZH2 = 11.4;    // bedroom's north wall; the little hall to the kids' room
const CX = XE / 2, CZ = ZK / 2;
// east windows: [z from, z to, sill, head]
const LIVING_WIN = [1.3, 2.7, 0.9, 2.25], BED_WIN = [7.15, 8.25, 1.2, 2.3], KIDS_WIN = [12.05, 13.15, 0.85, 2.25];
// doorways: [from, to] along their wall
const HALL_DOOR = [3.95, 4.8], EN_SUITE = [6.7, 7.6], DOOR5 = [3.95, 4.8], KIDS_DOOR = [10.25, 11.15];
// the backyard, south of the kitchen (z below 0), and its door in the south wall beside the fridge
export const YARD = { x0: 0, x1: 9.4, z0: -7.4, z1: 0 };   // the whole width of the house, 7.4 m deep
export const MEADOW = { x0: 0, x1: 9.4, z0: -13.4, z1: -7.4 };   // through a gate in the yard's back fence
const GATE = [1.45, 2.4];
export const NAT = { x0: 9.4, x1: 15.4, z0: -17.4, z1: -9.0 };   // Natalie's house, west of the meadow; its door is beside the pond                  // the gate's opening in that fence, just east of the flower bed
const YARD_DOOR = [8.25, 9.1];

// The sun moves: buildScene().setSun(minutes) places it. Sunrise is minute 0.
// It climbs the way it does at Tuscany's latitude: about 0.18 degrees a minute
// upwards while sliding 0.17 degrees a minute to the south.
const sunDir = new THREE.Vector3(-1, 0, 0);
export const SUNRISE = { start: -1, end: 45 };   // minutes covered by the animation

// [camera, target] in world coordinates (plan minus the centre)
const w = (x, y, z) => [x - CX, y, z - CZ];
export const views = {
  overview: [[1.2, 13.5, 10.8], [0, 0, 0.4]],
  living:   [w(4.7, 1.6, 3.6), w(1.4, 0.7, 1.2)],
  bedroom:  [w(3.5, 1.65, 9.65), w(0.7, 0.8, 7.0)],
  bathroom: [w(5.3, 1.75, 8.15), w(7.4, 0.95, 6.25)],
  kids:     [w(5.5, 1.6, 13.2), w(8.6, 0.9, 10.9)],
  yard:     [w(0.7, 2.7, -0.5), w(5.0, 0.2, -5.4)],
  natalie:  [w(14.9, 2.1, -9.4), w(11.4, 0.8, -12.6)],
  plan:     [[0, 22, -1.899], [0, 0, -1.9]],
};

export function buildScene(scene, renderer) {
  const hideFromAO = [];
  const root = new THREE.Group();          // plan coordinates live in here
  root.position.set(-CX, 0, -CZ);
  scene.add(root);


  // ---------- helpers ----------
  let seed = 7;
  const rand = () => { // small deterministic generator so the room looks the same on every load
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  // Materials are shared wherever colour, texture and options match, which lets
  // the final merge step fold many small meshes into a single draw call.
  const matCache = new Map();
  const mat = (color, map, extra) => {
    const key = `${color}|${map ? map.uuid : ''}|${extra ? JSON.stringify(extra) : ''}`;
    if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...(map && { map }), ...extra }));
    return matCache.get(key);
  };

  let cur = root;                           // where add() and group() put things unless told (Natalie's room borrows this)
  const magicExtras = { walls: [], inners: [], floors: [], ceils: [], skins: [], roofs: [] };
  const lightBoost = { k: 1 };                // the magic house fills its rooms with a little more light   // Natalie's house's materials, for the magic theme
  function add(geo, material, x, y, z, parent = cur) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  // Boxes get softly rounded edges so they catch a highlight instead of looking razor-cut.
  const box = (w, h, d, material, x, y, z, parent) => {
    const m = Math.min(w, h, d);
    const geo = m >= 0.02 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.012, m * 0.25)) : new THREE.BoxGeometry(w, h, d);
    return add(geo, material, x, y, z, parent);
  };
  const ball = (r, material, x, y, z, parent, sx = 1, sy = 1, sz = 1) => {
    const m = add(new THREE.SphereGeometry(r, 28, 18), material, x, y, z, parent);
    m.scale.set(sx, sy, sz);
    return m;
  };
  const cyl = (rTop, rBottom, h, material, x, y, z, parent) =>
    add(new THREE.CylinderGeometry(rTop, rBottom, h, 28), material, x, y, z, parent);
  const group = (x, y, z, rotY = 0, parent = cur) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    parent.add(g);
    return g;
  };
  // ---------- things Everly's squirrel can use ----------
  // Anything she can pick up, open or switch is kept `live`: it is not folded into
  // the merged meshes at the end and its transform is not frozen, so it can move.
  const live = new Set(), interactables = [];
  function pickable(obj, name, opts = {}) {
    live.add(obj);
    interactables.push({ kind: 'pick', obj, name, ...opts });
    return obj;
  }
  // Something with two states. apply(k) poses it for k from 0 (closed, off) to 1 (open, on);
  // update() eases k towards the state, `speed` times per second.
  // `near`: the parts she must be close to (a wardrobe's doors, so with them open she can reach in past them)
  function switchable(obj, name, apply, { on = false, verbs = ['open', 'close'], speed = 2.5, reach, near } = {}) {
    live.add(obj);
    const it = { kind: 'switch', obj, name, verbs, on, k: on ? 1 : 0, speed, apply, reach, near };
    apply(it.k);
    interactables.push(it);
    return it;
  }
  const LIGHT = { verbs: ['turn on', 'turn off'], speed: 30 };

  // A flat picture that hangs on a wall and, like the wall, is only visible from inside.
  const flat = (w, h, material, x, y, z, parent) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  // Many copies of one small shape in a single draw call.
  function scatter(geo, material, matrices, parent) {
    const im = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = im.receiveShadow = true;
    parent.add(im);
    return im;
  }

  // Rounded-corner slab lying flat; (x, y, z) is the centre of its underside.
  // mats = [top/bottom material, side material]
  function slab(w, h, d, r, mats, x, y, z, parent) {
    const s = new THREE.Shape(), a = -w / 2, b = -d / 2;
    s.moveTo(a + r, b); s.lineTo(a + w - r, b); s.quadraticCurveTo(a + w, b, a + w, b + r);
    s.lineTo(a + w, b + d - r); s.quadraticCurveTo(a + w, b + d, a + w - r, b + d);
    s.lineTo(a + r, b + d); s.quadraticCurveTo(a, b + d, a, b + d - r);
    s.lineTo(a, b + r); s.quadraticCurveTo(a, b, a + r, b);
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 12 });
    geo.rotateX(-Math.PI / 2);
    return add(geo, mats, x, y, z, parent);
  }

  // A pillow: pinched to nothing along its seam, plump in the middle, corners that stick out a little.
  function pillowGeo(w, d, t, n = 28) {
    const pos = [], uv = [], idx = [];
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        const u = -1 + 2 * i / n, v = -1 + 2 * j / n;
        const plump = Math.pow(Math.max(0, (1 - u * u) * (1 - v * v)), 0.3);
        const crease = 0.004 * Math.sin(u * 9 + v * 3) * Math.sin(v * 7 - u * 2);
        pos.push(u * w / 2 * (1 - 0.07 * (1 - v * v)), side * (t / 2) * plump * (1 + crease / t * 1.5), v * d / 2 * (1 - 0.07 * (1 - u * u)));
        uv.push((u + 1) / 2, (v + 1) / 2);
      }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, e = c + 1;
        side > 0 ? idx.push(a, c, b, b, c, e) : idx.push(a, b, c, b, e, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Fluff. Soft things get a coat of fine fibres drawn as stacked shells: each
  // shell is the surface pushed out a little further, and the shader keeps only
  // the dots where a fibre is still that long. One draw call per material.
  const furCache = new Map();
  function furMaterial(base, curl, shade) {
    const key = base.uuid + '|' + curl + '|' + shade;
    if (furCache.has(key)) return furCache.get(key);
    const m = new THREE.MeshStandardMaterial({ color: base.color, roughness: 1, alphaTest: 0.5, alphaToCoverage: true, ...(base.map && { map: base.map }) });
    m.onBeforeCompile = sh => {
      sh.uniforms.uCurl = { value: curl };
      sh.uniforms.uShade = { value: shade };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aShell;\nattribute vec2 furUv;\nvarying float vShell;\nvarying vec2 vFurUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShell = aShell;\nvFurUv = furUv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vShell; varying vec2 vFurUv; uniform float uCurl, uShade;
          float furHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
        .replace('#include <alphatest_fragment>', `
          vec2 fu = vFurUv + uCurl * vShell * vec2(sin(vFurUv.y * 1.7), cos(vFurUv.x * 1.7));   // curl the fibre as it grows
          vec2 cell = floor(fu);
          float len = 0.35 + 0.65 * furHash(cell);                                              // each fibre its own length
          vec2 root = (vec2(furHash(cell + 7.3), furHash(cell + 19.1)) - 0.5) * 0.4;
          float r = length(fract(fu) - 0.5 - root) * 2.0;
          diffuseColor.a = (1.0 - vShell / len) - r * 0.9 + 0.5;                                // tapers to a tip
          diffuseColor.rgb *= mix(uShade, 1.06, vShell);                                           // darker down in the pile
          #include <alphatest_fragment>`);
    };
    m.customProgramCacheKey = () => 'fur';
    furCache.set(key, m);
    return m;
  }
  // uvSize = [metres per unit of u, metres per unit of v]; guessed from the bounding box when omitted.
  // With `parent`, the coat is built in that object's own space and hung on it, so it moves with it.
  function fluff(meshes, { length, layers, strand, curl = 0, droop = 0.25, shade = 0.5, uvSize, parent }) {
    const byMat = new Map(), toParent = new THREE.Matrix4();
    if (parent) { parent.updateWorldMatrix(true, false); toParent.copy(parent.matrixWorld).invert(); }
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      const place = parent ? toParent.clone().multiply(mesh.matrixWorld) : mesh.matrixWorld;
      const src = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(place);
      src.computeBoundingBox();
      const size = src.boundingBox.getSize(new THREE.Vector3());
      const us = (uvSize ? uvSize[0] : Math.PI * Math.max(size.x, size.z)) / strand;
      const vs = (uvSize ? uvSize[1] : Math.PI / 2 * Math.max(size.y, Math.min(size.x, size.z))) / strand;
      const P = src.attributes.position, N = src.attributes.normal, UV = src.attributes.uv, n = P.count;
      if (!byMat.has(mesh.material)) byMat.set(mesh.material, []);
      for (let i = 1; i <= layers; i++) {
        const t = i / layers, out = length * t, sag = droop * length * t * t;
        const pos = new Float32Array(n * 3), fu = new Float32Array(n * 2);
        for (let k = 0; k < n; k++) {
          pos[3 * k] = P.getX(k) + N.getX(k) * out;
          pos[3 * k + 1] = P.getY(k) + N.getY(k) * out - sag;
          pos[3 * k + 2] = P.getZ(k) + N.getZ(k) * out;
          fu[2 * k] = UV.getX(k) * us; fu[2 * k + 1] = UV.getY(k) * vs;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', N.clone());
        g.setAttribute('uv', UV.clone());
        g.setAttribute('furUv', new THREE.BufferAttribute(fu, 2));
        g.setAttribute('aShell', new THREE.BufferAttribute(new Float32Array(n).fill(t), 1));
        byMat.get(mesh.material).push(g);
      }
      src.dispose();
    }
    for (const [material, parts] of byMat) {
      const coat = new THREE.Mesh(mergeGeometries(parts), furMaterial(material, curl, shade));
      coat.receiveShadow = true;
      (parent || scene).add(coat);
      hideFromAO.push(coat);      // the solid surface underneath does the occluding
      parts.forEach(g => g.dispose());
    }
  }

  // pictures with the kitten in them remember how they were drawn, so the magic house can
  // redraw them in wizard style (a pointed hat on the kitten, stars instead of hearts)
  let kittyUsed = false, wizardArt = false;
  const kittyTexs = [];
  function tex(w, h, draw, repeatX = 1, repeatY = repeatX) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    kittyUsed = false;
    draw(c.getContext('2d'), w, h);
    const usedKitty = kittyUsed;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = 8;
    if (usedKitty) kittyTexs.push({ t, draw });
    return t;
  }
  function redrawKitties() {
    for (const { t, draw } of kittyTexs) { const g = t.image.getContext('2d'); g.clearRect(0, 0, t.image.width, t.image.height); kittyUsed = false; draw(g, t.image.width, t.image.height); t.needsUpdate = true; }
  }

  // ---------- textures ----------
  // Soft blush plaster. One tile = 2.5 m.
  const plasterTex = tex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#fbe3ea'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1200; i++) {
      const x = rand() * w, y = rand() * h, r = 12 + rand() * 70;
      g.fillStyle = rand() < 0.5 ? 'rgba(255,250,246,0.06)' : 'rgba(214,168,170,0.045)';
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill(); }
    }
  }, 1 / 2.5);
  const stuccoTex = plasterTex;            // the window reveals use this name

  // Pale oak planks, 0.18 m wide; the texture holds eight of them (1.44 m square).
  const plankTex = tex(1024, 1024, (g, w, h) => {
    const n = 8, pw = w / n;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {                       // each plank is a few boards end to end
        const y0 = (k + (i % 2) * 0.5) * h / 3 % h;
        g.fillStyle = `hsl(${30 + rand() * 6}, ${36 + rand() * 10}%, ${80 + rand() * 6}%)`;
        g.fillRect(i * pw, y0, pw, h / 3);
        if (y0 + h / 3 > h) g.fillRect(i * pw, 0, pw, y0 + h / 3 - h);
        g.fillStyle = 'rgba(120,90,60,0.35)'; g.fillRect(i * pw, y0, pw, 2);
      }
      g.strokeStyle = 'rgba(150,115,80,0.16)';
      for (let k = 0; k < 14; k++) {
        const x = i * pw + 6 + rand() * (pw - 12);
        g.lineWidth = 1 + rand() * 2;
        g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, h / 3, x - 6, 2 * h / 3, x, h); g.stroke();
      }
      g.fillStyle = 'rgba(110,80,55,0.45)'; g.fillRect(i * pw, 0, 2, h);
    }
  }, 1 / 1.44);

  // Glazed bathroom tiles: pink and white checks, 0.15 m each (the texture holds 4 x 4).
  const tileTex = (rx, ry) => tex(256, 256, (g, s) => {
    g.fillStyle = '#f2efe9'; g.fillRect(0, 0, s, s);
    const q = s / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#f9c6d4' : '#fdfbf7';
      g.fillRect(i * q + 2, j * q + 2, q - 4, q - 4);
    }
  }, rx, ry);


  // Little hearts and stars on pink, for the duvet. One tile = 0.5 m.
  const duvetTex = tex(512, 512, (g, s) => {
    g.fillStyle = '#f9cfdb'; g.fillRect(0, 0, s, s);
    const heart = (x, y, k) => {
      g.save(); g.translate(x, y); g.scale(k, k); g.beginPath();
      g.moveTo(0, 8); g.bezierCurveTo(-22, -6, -12, -26, 0, -12); g.bezierCurveTo(12, -26, 22, -6, 0, 8); g.fill(); g.restore();
    };
    const star = (x, y, r) => {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.fill();
    };
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = (i + 0.25 + (j % 2) * 0.5) * s / 4, y = (j + 0.5) * s / 4;
      g.fillStyle = '#ffffff'; heart(x, y, 1.1);
      g.fillStyle = '#fff3b8'; star(x + s / 8, y + s / 9, 9);
    }
  }, 2, 2);

  // Polka dots: (background, dot colour, repeats).
  const dotsTex = (bg, dot, rx, ry = rx) => tex(256, 256, (g, s) => {
    g.fillStyle = bg; g.fillRect(0, 0, s, s);
    g.fillStyle = dot;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.beginPath(); g.arc((i + 0.25 + (j % 2) * 0.5) * s / 4, (j + 0.5) * s / 4, s / 22, 0, Math.PI * 2); g.fill();
    }
  }, rx, ry);

  // The desk plant's pot: cream with pink waves, as drawn.
  const wavyTex = tex(256, 128, (g, w, h) => {
    g.fillStyle = '#fff3ea'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f2a0b5'; g.lineWidth = 7;
    for (const y of [32, 64, 96]) { g.beginPath(); for (let x = 0; x <= w; x += 4) g.lineTo(x, y + 9 * Math.sin(x / w * Math.PI * 8)); g.stroke(); }
  });

  // The doormat: "Hi", as written on both mats in the sketch.
  const hiTex = tex(512, 320, (g, w, h) => {
    g.fillStyle = '#d9bb8c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = rand() < 0.5 ? 'rgba(120,85,40,0.18)' : 'rgba(255,240,210,0.15)'; g.fillRect(rand() * w, rand() * h, 2, 6); }
    g.fillStyle = '#5a3a22'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 190px "Arial Rounded MT Bold", Arial, sans-serif'; g.fillText('Hi', w / 2, h / 2 + 8);
  });

  // A kitten cushion face (pointed ears, whiskers).
  const bunnyFaceTex = tex(256, 256, (g, s) => {
    g.fillStyle = '#fff8f0'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#f7b2c4';
    for (const k of [-1, 1]) { g.beginPath(); g.moveTo(128 + k * 40, 40); g.lineTo(128 + k * 86, 8); g.lineTo(128 + k * 82, 70); g.closePath(); g.fill(); }
    g.strokeStyle = '#8a6a5a'; g.lineWidth = 3;
    for (const k of [-1, 1]) for (const d of [-6, 6]) { g.beginPath(); g.moveTo(128 + k * 40, 156 + d); g.lineTo(128 + k * 100, 150 + d * 2); g.stroke(); }
    g.fillStyle = '#3a2a2e';
    for (const x of [96, 160]) { g.beginPath(); g.arc(x, 130, 10, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#f5a3b8'; g.beginPath(); g.ellipse(128, 150, 9, 6, 0, 0, Math.PI * 2); g.fill();
    for (const x of [74, 182]) { g.globalAlpha = 0.5; g.beginPath(); g.ellipse(x, 158, 16, 9, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
    g.strokeStyle = '#3a2a2e'; g.lineWidth = 4;
    g.beginPath(); g.arc(120, 160, 8, 0, Math.PI); g.stroke(); g.beginPath(); g.arc(136, 160, 8, 0, Math.PI); g.stroke();
  });

  // The bedroom print: a rainbow and a cloud over a sleeping kitten and the moon.
  const printTex = tex(512, 666, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#d9e8fb'); bg.addColorStop(1, '#fbe3ec');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    ['#f6b3c4', '#fbd9a4', '#fff0a8', '#bfe6d6', '#c6dcf5', '#d9c8f0'].forEach((c, i) => {
      g.strokeStyle = c; g.lineWidth = 22; g.beginPath(); g.arc(w / 2, 420, 200 - i * 22, Math.PI, 0); g.stroke();
    });
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[150, 410, 52], [210, 380, 64], [280, 400, 56], [340, 420, 44], [230, 430, 60]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(400, 110, 46, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d9e8fb'; g.beginPath(); g.arc(420, 96, 42, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff8f0';                                  // a kitten curled up asleep on the cloud
    g.beginPath(); g.ellipse(250, 330, 56, 34, 0, 0, Math.PI * 2); g.fill();
    for (const [x0, x1, x2] of [[204, 212, 224], [228, 238, 248]]) { g.beginPath(); g.moveTo(x0, 312); g.lineTo(x1, 286); g.lineTo(x2, 310); g.closePath(); g.fill(); }
    g.strokeStyle = '#3a2a2e'; g.lineWidth = 3; g.beginPath(); g.arc(226, 328, 6, 0, Math.PI); g.stroke();
    g.fillStyle = '#8a7a9a'; g.font = 'italic 34px Georgia, serif'; g.textAlign = 'center'; g.fillText('sweet dreams', w / 2, 590);
  });

  const woodTex = (base, grain, rep = 1) => tex(1024, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = grain;
    for (let i = 0; i < 260; i++) {
      const y = rand() * h;
      g.globalAlpha = 0.06 + rand() * 0.22; g.lineWidth = 1 + rand() * 3;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(w / 3, y + rand() * 14 - 7, 2 * w / 3, y + rand() * 14 - 7, w, y); g.stroke();
    }
    g.globalAlpha = 1;
  }, rep);

  const plaidTex = (base, band, line, rx, ry = rx) => tex(256, 256, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.fillStyle = band; g.globalAlpha = 0.55;
    g.fillRect(0, 40, s, 68); g.fillRect(40, 0, 68, s);
    g.globalAlpha = 1; g.strokeStyle = line; g.lineWidth = 6;
    g.beginPath(); g.moveTo(0, 184); g.lineTo(s, 184); g.moveTo(184, 0); g.lineTo(184, s); g.stroke();
  }, rx, ry);

  const linenTex = (base, thread, rx, ry) => tex(256, 256, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.strokeStyle = thread;
    for (let i = 0; i < s; i += 4) {
      g.globalAlpha = 0.1 + rand() * 0.2; g.lineWidth = 1;
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.moveTo(0, i); g.lineTo(s, i); g.stroke();
    }
    g.globalAlpha = 1;
  }, rx, ry);

  const wovenTex = (rx, ry) => tex(256, 256, (g, s) => {
    g.fillStyle = '#e3c88c'; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#a57f3e'; g.lineWidth = 5;
    for (let y = 16; y < s; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    g.lineWidth = 3;
    for (let x = 16; x < s; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }, rx, ry);

  // Chunky knit for throws: ribs of little V stitches.
  const knitTex = (base, light, dark, rx, ry) => tex(128, 128, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.lineWidth = 5; g.lineCap = 'round';
    for (let x = 0; x < s; x += 32) for (let y = -8; y < s; y += 16) {
      g.strokeStyle = light; g.beginPath(); g.moveTo(x + 4, y); g.lineTo(x + 16, y + 12); g.stroke();
      g.strokeStyle = dark; g.beginPath(); g.moveTo(x + 28, y); g.lineTo(x + 16, y + 12); g.stroke();
    }
  }, rx, ry);

  // A kitten, drawn flat: a round cream face, pointed ears with pink insides, big black
  // eyes, a pink nose, whiskers, pink cheeks and a pink bow by one ear. Used on the rugs,
  // the bedding, the cushions, the prints and the cartoon on the TV.
  function drawKitty(g, cx, cy, s) {
    kittyUsed = true;
    g.save(); g.translate(cx, cy);
    g.lineWidth = s * 0.03; g.strokeStyle = '#c99a7a'; g.lineJoin = 'round';
    const poly = (pts, fill, stroke = true) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)); g.closePath(); g.fillStyle = fill; g.fill(); if (stroke) g.stroke(); };
    const ell = (x, y, rx, ry, rot, fill, stroke = true) => { g.beginPath(); g.ellipse(x * s, y * s, rx * s, ry * s, rot, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); if (stroke) g.stroke(); };
    for (const k of [-1, 1]) {
      poly([[k * 0.58, -0.12], [k * 0.5, -0.82], [k * 0.1, -0.46]], '#fff3e8');
      poly([[k * 0.48, -0.22], [k * 0.45, -0.66], [k * 0.2, -0.44]], '#f7b2c4', false);
    }
    ell(0, 0, 0.64, 0.52, 0, '#fff3e8');
    for (const k of [-1, 1]) {
      ell(k * 0.22, 0.04, 0.06, 0.085, 0, '#2a1d20', false);
      ell(k * 0.22 - 0.02, 0.0, 0.022, 0.026, 0, '#ffffff', false);
      ell(k * 0.4, 0.2, 0.1, 0.06, 0, 'rgba(247,150,175,0.55)', false);
      g.lineWidth = s * 0.018; g.strokeStyle = '#8a6a5a';
      for (const d of [-0.05, 0.05]) { g.beginPath(); g.moveTo(k * 0.34 * s, (0.16 + d) * s); g.lineTo(k * 0.72 * s, (0.12 + d * 2.2) * s); g.stroke(); }
    }
    poly([[-0.05, 0.13], [0.05, 0.13], [0, 0.19]], '#f28ba0', false);
    g.lineWidth = s * 0.02; g.strokeStyle = '#2a1d20';
    for (const k of [-1, 1]) { g.beginPath(); g.arc(k * 0.045 * s, 0.21 * s, 0.045 * s, 0, Math.PI); g.stroke(); }
    // the bow
    g.lineWidth = s * 0.02; g.strokeStyle = '#d9799b';
    for (const k of [-1, 1]) poly([[0.42, -0.42], [0.42 + k * 0.17, -0.52], [0.42 + k * 0.17, -0.3]], '#f7a8c4');
    ell(0.42, -0.42, 0.05, 0.05, 0, '#f48fb1');
    if (wizardArt) {                                       // in the magic house she wears a pointed wizard hat with a star
      g.save(); g.rotate(-0.12);
      poly([[-0.42, -0.36], [0.42, -0.36], [0.12, -1.25], [-0.02, -1.32]], '#5b3a9c');
      g.fillStyle = '#e8c45a'; g.fillRect(-0.44 * s, -0.42 * s, 0.88 * s, 0.1 * s);
      g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = (k % 2 ? 0.05 : 0.12) * s; g.lineTo(0.02 * s + Math.cos(a) * r, -0.8 * s + Math.sin(a) * r); } g.closePath(); g.fill();
      g.restore();
    }
    g.restore();
  }
  const heart2d = (g, x, y, k) => {
    if (wizardArt) {                                       // stars instead of hearts in the magic house
      g.save(); g.translate(x, y); g.scale(k, k); g.beginPath();
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 6 : 14; g.lineTo(Math.cos(a) * r, Math.sin(a) * r - 2); }
      g.closePath(); const f = g.fillStyle; g.fillStyle = '#f2c94c'; g.fill(); g.fillStyle = f; g.restore();
      return;
    }
    g.save(); g.translate(x, y); g.scale(k, k); g.beginPath();
    g.moveTo(0, 8); g.bezierCurveTo(-22, -6, -12, -26, 0, -12); g.bezierCurveTo(12, -26, 22, -6, 0, 8); g.fill(); g.restore();
  };
  const flower2d = (g, x, y, r) => {
    g.fillStyle = '#ffffff';
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.8, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#f6cf3a'; g.beginPath(); g.arc(x, y, r * 0.6, 0, Math.PI * 2); g.fill();
  };

  // What is on TV: kitty hopping across a meadow under a sky that slowly changes
  // colour, with hearts floating up. In the magic house it is a wizard cartoon instead:
  // a kitten in a pointed hat flying a broomstick over a castle under the moon, with a
  // trail of sparkles, an owl flapping by and shooting stars. Redrawn fifteen times a
  // second while it is on.
  const tvShow = (() => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const g = c.getContext('2d'), texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    let time = 0, wait = 0, magicOn = false;
    const stars = Array.from({ length: 60 }, (_, i) => [((i * 97) % 320), ((i * 53) % 110), (i % 7) / 7]);
    const drawMagic = () => {
      const sky = g.createLinearGradient(0, 0, 0, 180);
      sky.addColorStop(0, '#141a4a'); sky.addColorStop(0.7, '#3a2a6e'); sky.addColorStop(1, '#6a3a7a');
      g.fillStyle = sky; g.fillRect(0, 0, 320, 180);
      for (const [x, y, ph] of stars) { g.globalAlpha = 0.5 + 0.5 * Math.sin(time * 3 + ph * 6); g.fillStyle = '#fff8d8'; g.fillRect(x, y, 1.6, 1.6); }
      g.globalAlpha = 1;
      g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(262, 36, 18, 0, Math.PI * 2); g.fill();                 // the moon
      g.fillStyle = 'rgba(255,243,184,0.15)'; g.beginPath(); g.arc(262, 36, 28, 0, Math.PI * 2); g.fill();
      // a shooting star now and then
      const sh = (time * 0.4) % 1;
      if (sh < 0.25) { const k = sh / 0.25, x = 40 + k * 160, y = 14 + k * 40; g.strokeStyle = `rgba(255,255,230,${1 - k})`; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 26, y - 7); g.stroke(); }
      // hills and a castle on them, its windows lit
      g.fillStyle = '#20183c'; g.beginPath(); g.ellipse(80, 196, 170, 50, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(270, 200, 150, 44, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2b2350';
      const tower = (x, w, h, roof) => { g.fillRect(x - w / 2, 160 - h, w, h); g.beginPath(); g.moveTo(x - w / 2 - 3, 160 - h); g.lineTo(x, 160 - h - roof); g.lineTo(x + w / 2 + 3, 160 - h); g.fill(); };
      g.fillRect(160, 118, 90, 42);
      tower(160, 18, 66, 22); tower(250, 16, 56, 20); tower(205, 22, 80, 28); tower(183, 10, 50, 16);
      g.fillStyle = '#ffd36e';
      for (const [x, y] of [[158, 110], [205, 100], [205, 118], [248, 120], [175, 135], [195, 140], [225, 136], [240, 142]]) g.fillRect(x - 2, y, 4, 6);
      // the owl, flapping across
      const ox = 320 - ((time * 30) % 380), oy = 50 + Math.sin(time * 2) * 6, flap = Math.sin(time * 12) * 6;
      g.fillStyle = '#c8a070'; g.beginPath(); g.ellipse(ox, oy, 6, 7, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(ox - 4, oy); g.lineTo(ox - 15, oy - flap); g.lineTo(ox - 3, oy + 3); g.fill();
      g.beginPath(); g.moveTo(ox + 4, oy); g.lineTo(ox + 15, oy - flap); g.lineTo(ox + 3, oy + 3); g.fill();
      // the wizard kitten on her broomstick, with a trail of sparkles behind her
      const x = -40 + (time * 50) % 400, y = 82 + Math.sin(time * 2.2) * 18, tilt = Math.cos(time * 2.2) * 0.15;
      for (let i = 1; i < 14; i++) { const tx = x - 40 - i * 7, ty = 82 + Math.sin((time - i * 0.14) * 2.2) * 18 + 16; g.globalAlpha = 1 - i / 14; g.fillStyle = i % 2 ? '#ffe08a' : '#ffffff'; g.beginPath(); g.arc(tx, ty, 2.4 - i * 0.12, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
      g.save(); g.translate(x, y); g.rotate(tilt);
      g.strokeStyle = '#8a5a32'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(-44, 16); g.lineTo(34, 12); g.stroke();       // the broom
      g.fillStyle = '#d9b46a'; g.beginPath(); g.moveTo(-40, 16); g.lineTo(-62, 6); g.lineTo(-64, 26); g.closePath(); g.fill();
      g.fillStyle = '#1f1b33'; g.beginPath(); g.moveTo(-14, 4); g.lineTo(-30, 20); g.lineTo(-6, 20); g.closePath(); g.fill();   // her cape, flying out
      drawKitty(g, 0, 0, 22);
      g.fillStyle = '#2b2459'; g.beginPath(); g.moveTo(-15, -12); g.lineTo(15, -12); g.lineTo(6, -40); g.lineTo(-2, -44); g.closePath(); g.fill();   // her hat
      g.fillStyle = '#e8c45a'; g.fillRect(-15, -14, 30, 3);
      g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 1.6 : 4; g.lineTo(2 + Math.cos(a) * r, -26 + Math.sin(a) * r); } g.fill();
      g.restore();
      texture.needsUpdate = true;
    };
    const draw = () => {
      if (magicOn) return drawMagic();
      const sky = g.createLinearGradient(0, 0, 0, 180);
      sky.addColorStop(0, `hsl(${(200 + time * 12) % 360}, 75%, 80%)`);
      sky.addColorStop(1, '#fde6ee');
      g.fillStyle = sky;
      g.fillRect(0, 0, 320, 180);
      g.fillStyle = '#c3e8b4';
      g.beginPath(); g.ellipse(160, 200, 260, 70, 0, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 6; i++) flower2d(g, 20 + i * 56, 160 + (i % 2) * 8, 5);
      g.fillStyle = '#f48fb1';
      for (let i = 0; i < 7; i++) heart2d(g, (i * 53 + 25) % 320, 190 - ((time * 28 + i * 41) % 230), 0.5 + (i % 3) * 0.2);
      const x = 40 + (time * 45) % 260, hop = Math.abs(Math.sin(time * 4.2));
      drawKitty(g, x, 118 - hop * 26, 46);
      texture.needsUpdate = true;
    };
    draw();
    return {
      texture, on: false,
      tick(dt) { if (!this.on) return; time += dt; wait -= dt; if (wait <= 0) { wait = 1 / 15; draw(); } },
      setMagic(on) { magicOn = on; draw(); },
    };
  })();

  // The living-room rug: blush pink, a white scalloped border, kitty in the middle, hearts and daisies about her.
  const rugTex = tex(1024, 738, (g, w, h) => {
    g.fillStyle = '#fde3ec'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    for (let x = 40; x < w - 20; x += 46) for (const y of [30, h - 30]) { g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2); g.fill(); }
    for (let y = 40; y < h - 20; y += 46) for (const x of [30, w - 30]) { g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#f4a6bf'; g.lineWidth = 10; g.strokeRect(62, 62, w - 124, h - 124);
    for (let i = 0; i < 30; i++) {
      const x = 110 + rand() * (w - 220), y = 110 + rand() * (h - 220);
      if (Math.hypot(x - w / 2, (y - h / 2 - 40) * 1.2) < 270) continue;
      if (i % 2) { g.fillStyle = '#f7a8c4'; heart2d(g, x, y, 1.1); } else flower2d(g, x, y, 11);
    }
    drawKitty(g, w / 2, h / 2 + 70, 240);
  });
  // The kids' round rug: kitty in a ring of flowers.
  const melodyRoundTex = tex(1024, 1024, (g, s) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#f9c1d3'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.47, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fde3ec'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; flower2d(g, s / 2 + Math.cos(a) * s * 0.435, s / 2 + Math.sin(a) * s * 0.435, 14); }
    drawKitty(g, s / 2, s / 2 + 90, 260);
  });
  // Bedding: little kitty faces and hearts on pale pink. One tile = 0.5 m.
  const melodyBedTex = tex(512, 512, (g, s) => {
    g.fillStyle = '#fde6ee'; g.fillRect(0, 0, s, s);
    for (const [x, y] of [[128, 150], [384, 406]]) drawKitty(g, x, y, 62);
    g.fillStyle = '#f7a8c4';
    for (const [x, y] of [[384, 140], [128, 400]]) heart2d(g, x, y, 1.3);
    for (const [x, y] of [[250, 270], [20, 270], [250, 20], [490, 500]]) flower2d(g, x, y, 9);
  }, 2, 2);
  // A cushion face.
  const melodyCushionTex = tex(256, 256, (g, s) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    drawKitty(g, s / 2, s / 2 + 40, 92);
  });
  // A print for the walls: kitty among flowers under a pastel sky.
  const melodyPosterTex = tex(512, 682, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#dff0fb'); bg.addColorStop(1, '#fde3ec');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[90, 110, 40], [140, 95, 52], [190, 112, 38], [380, 70, 30], [420, 60, 40], [455, 75, 28]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#bfe6c8'; g.beginPath(); g.ellipse(w / 2, h + 60, w * 0.8, 200, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 16; i++) flower2d(g, 30 + rand() * (w - 60), h - 120 + rand() * 100, 10 + rand() * 6);
    drawKitty(g, w / 2, h / 2 + 50, 170);
    g.fillStyle = '#f7a8c4';
    for (const [x, y] of [[80, 300], [440, 260], [420, 420]]) heart2d(g, x, y, 1.4);
  });


  // The land outside. The house stands in its own garden on the top of a hill, so
  // past the lawn the country falls away below: a ring of distant ridges on the
  // horizon, then the valley floor falling away beneath the window, a patchwork
  // of fields, vineyards, white roads and farmhouses. Painted on a clear
  // background; the sky, the clouds and the light on the land come from the shader.
  const LAND = { w: 8192, h: 1280, horizon: 466 };        // the horizon sits 14 m up a 22 m tall backdrop
  const landTex = tex(LAND.w, LAND.h, (g, w, h) => {
    const H0 = LAND.horizon, wrap = draw => { for (const ox of [-w, 0, w]) draw(ox); };
    // two faint ridges right on the horizon, low enough for the sun to clear within minutes
    [['#8d8fb0', 0, 7, 3, 7], ['#7f879c', 14, 12, 4, 9]].forEach(([color, drop, amp, k1, k2]) => {
      const p1 = rand() * 6, p2 = rand() * 6;
      g.fillStyle = color;
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) g.lineTo(x, H0 + drop + amp * Math.sin(x / w * Math.PI * 2 * k1 + p1) + amp * 0.5 * Math.sin(x / w * Math.PI * 2 * k2 + p2));
      g.lineTo(w, h); g.fill();
    });
    // the valley floor: rows of fields that grow as they come nearer (lower on the canvas)
    const palette = ['#6f7f45', '#8a8f4e', '#a39a5a', '#7b6f44', '#5f7340', '#93834f', '#4f6a3c', '#b0a468', '#667a3e', '#9c8f58'];
    const rows = 16, top = H0 + 30, rowY = i => top + (h - top) * Math.pow(i / rows, 1.7);
    for (let i = 0; i < rows; i++) {
      const y0 = rowY(i), y1 = rowY(i + 1), scale = 0.25 + i / rows * 2.2;
      let x = 0;
      while (x < w) {
        const fw = Math.min(w - x, (120 + rand() * 260) * scale), lean = (rand() - 0.5) * 60 * scale;
        g.fillStyle = palette[rand() * palette.length | 0];
        g.beginPath(); g.moveTo(x, y0); g.lineTo(x + fw, y0); g.lineTo(x + fw + lean, y1 + 1); g.lineTo(x + lean, y1 + 1); g.fill();
        if (rand() < 0.3) {                               // a vineyard or ploughed field: fine parallel rows
          g.save(); g.clip(); g.strokeStyle = 'rgba(40,50,25,0.35)'; g.lineWidth = Math.max(1, scale);
          for (let k = x - 80; k < x + fw + 80; k += 7 * scale + 3) { g.beginPath(); g.moveTo(k, y0); g.lineTo(k + lean, y1); g.stroke(); }
          g.restore();
        }
        g.strokeStyle = 'rgba(38,52,30,0.7)'; g.lineWidth = 1.5 * scale;       // hedge down the side
        g.beginPath(); g.moveTo(x + fw, y0); g.lineTo(x + fw + lean, y1); g.stroke();
        x += fw;
      }
      g.fillStyle = 'rgba(38,52,30,0.7)'; g.fillRect(0, y0 - scale, w, 2 * scale);   // hedge along the top
      for (let k = 0; k < 46; k++) {                      // cypresses and round oaks
        const tx = rand() * w, ty = y0 + rand() * (y1 - y0), th = (7 + rand() * 9) * scale, cypress = rand() < 0.6;
        g.fillStyle = cypress ? '#26392a' : '#3c5230';
        wrap(ox => { g.beginPath(); g.ellipse(tx + ox, ty - th * (cypress ? 0.5 : 0.3), th * (cypress ? 0.16 : 0.42), th * (cypress ? 0.55 : 0.34), 0, 0, Math.PI * 2); g.fill(); });
      }
      if (i > 2 && i < 13) for (let k = 0; k < 5; k++) {  // farmhouses
        const fx = rand() * w, fy = y0 + (y1 - y0) * 0.5, u = 5 * scale;
        wrap(ox => {
          g.fillStyle = '#b9a586'; g.fillRect(fx + ox - u * 1.6, fy - u * 1.5, u * 3.2, u * 1.6);
          g.fillStyle = '#8a4a34'; g.beginPath(); g.moveTo(fx + ox - u * 2, fy - u * 1.5); g.lineTo(fx + ox, fy - u * 2.5); g.lineTo(fx + ox + u * 2, fy - u * 1.5); g.fill();
        });
      }
    }
    // white gravel roads winding down from the horizon
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let r = 0; r < 5; r++) {
      const baseX = (r + 0.5) * w / 5 + (rand() - 0.5) * 300, ph = rand() * 6;
      for (let i = 0; i < 60; i++) {
        const t0 = i / 60, t1 = (i + 1) / 60, at = t => [baseX + 380 * Math.sin(t * 7 + ph) * t + 200 * t, top + (h - top) * Math.pow(t, 1.7)];
        const [xa, ya] = at(t0), [xb, yb] = at(t1);
        g.strokeStyle = '#d9cdb4'; g.lineWidth = 1.5 + t0 * 16;
        wrap(ox => { g.beginPath(); g.moveTo(xa + ox, ya); g.lineTo(xb + ox, yb); g.stroke(); });
      }
    }
    // distance: haze thickest at the horizon, and mist lying in the valley
    const haze = g.createLinearGradient(0, H0 - 10, 0, H0 + 420);
    haze.addColorStop(0, 'rgba(176,170,196,0.85)'); haze.addColorStop(0.25, 'rgba(176,170,196,0.5)'); haze.addColorStop(1, 'rgba(176,170,196,0)');
    g.globalCompositeOperation = 'source-atop';          // only where land has been painted
    g.fillStyle = haze; g.fillRect(0, H0 - 10, w, 430);
    for (let i = 0; i < 36; i++) {
      const mx = rand() * w, my = H0 + 60 + rand() * 300, mw = 300 + rand() * 700;
      const mist = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      mist.addColorStop(0, 'rgba(255,236,226,0.5)'); mist.addColorStop(1, 'rgba(255,236,226,0)');
      wrap(ox => { g.save(); g.translate(mx + ox, my); g.scale(mw, 22 + rand() * 30); g.fillStyle = mist; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore(); });
    }
    g.globalCompositeOperation = 'source-over';
  });

  // The house's outside: painted clapboard, one metre of it per tile (six boards).
  const sidingTex = tex(256, 256, (g, s) => {
    for (let i = 0; i < 6; i++) {
      const y = i * s / 6, b = g.createLinearGradient(0, y, 0, y + s / 6);
      b.addColorStop(0, '#fff1ea'); b.addColorStop(0.85, '#f9dfd6'); b.addColorStop(1, '#d9b8b0');
      g.fillStyle = b; g.fillRect(0, y, s, s / 6);
    }
    for (let i = 0; i < 300; i++) { g.fillStyle = 'rgba(160,120,110,0.05)'; g.fillRect(rand() * s, rand() * s, 20 + rand() * 60, 1); }
  });
  // Roof shingles, rose pink, in staggered rows (half a metre per tile).
  const shingleTex = tex(256, 256, (g, s) => {
    g.fillStyle = '#c96f86'; g.fillRect(0, 0, s, s);
    for (let r = 0; r < 8; r++) for (let c = -1; c < 9; c++) {
      const x = (c + (r % 2) * 0.5) * s / 8, y = r * s / 8;
      g.fillStyle = `hsl(${342 + rand() * 8}, ${45 + rand() * 12}%, ${60 + rand() * 10}%)`;
      g.beginPath(); g.moveTo(x + 1, y); g.lineTo(x + s / 8 - 1, y); g.lineTo(x + s / 8 - 1, y + s / 8 - 4);
      g.quadraticCurveTo(x + s / 16, y + s / 8 + 2, x + 1, y + s / 8 - 4); g.fill();
    }
  });
  // The castle's walls: pale dressed stone, coursed in blocks.
  const stoneTex = tex(256, 256, (g, s) => {
    g.fillStyle = '#a8a196'; g.fillRect(0, 0, s, s);
    for (let r = 0; r < 8; r++) for (let c = -1; c < 6; c++) {
      const x = (c + (r % 2) * 0.5) * s / 6, y = r * s / 8;
      g.fillStyle = `hsl(36, ${6 + rand() * 6}%, ${70 + rand() * 14}%)`;
      g.fillRect(x + 1.5, y + 1.5, s / 6 - 3, s / 8 - 3);
    }
  }, 2, 3);

  // ---------- shared materials: a soft pastel palette with gold accents ----------
  const P = { pink: 0xf7b6c8, blush: 0xfbe0e8, mint: 0xbfe6d6, lilac: 0xd9c8f0, butter: 0xfbe7a6, sky: 0xc6e2f5, cream: 0xfff6ea, white: 0xfdfaf6 };
  const paint = c => mat(c, null, { roughness: 0.5 });
  const wood = (base, grain, rep) => { const t = woodTex(base, grain, rep); return mat(0xffffff, t, { bumpMap: t, bumpScale: 0.5, roughness: 0.6 }); };
  const oak = wood('#ecd9bd', '#c4a47c');
  const gold = mat(0xe2bd6b, null, { metalness: 0.85, roughness: 0.3 });
  const chrome = mat(0xeef0f3, null, { metalness: 1, roughness: 0.18 });
  const porcelain = mat(0xffffff, null, { roughness: 0.12 });
  const cream = paint(P.cream);
  const velvet = c => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.85, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffffff) });
  const leafGreen = mat(0x6fae7c, null, { roughness: 0.6 });
  // the window parts: white frames, gold fittings
  const frameWood = paint(P.white), iron = gold, brass = gold, stone = paint(P.white);
  // Bevelled panes use real transmission, so the view outside bends at the bevels.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, roughness: 0.02, ior: 1.52, thickness: 0.06, specularIntensity: 1 });
  // A box with properly round, soft edges (radius r), for the plump cartoon furniture.
  const soft = (w, h, d, r, material, x, y, z, parent) =>
    add(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, Math.min(w, h, d) / 2.01)), material, x, y, z, parent);
  const turn = (pts, segs = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);

  // ---------- lighting ----------
  // Every lamp starts off. The only real light is the sun, and it moves: setSun()
  // near the end of this file drives everything declared here.
  scene.background = new THREE.Color(0x090b12);
  const skyFill = new THREE.HemisphereLight(0x7f93cc, 0x3c2a20, 0.1);     // what little the sky gives
  scene.add(skyFill);

  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.target.position.set(0, 1.3, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.015;
  sun.shadow.radius = 2;
  // The sun comes from the east (-x), so its shadow camera spans the home's whole north-south length.
  const sunBox = { left: -25, right: 25, top: 2.8, bottom: -2.8, near: 0.5, far: 30 };
  Object.assign(sun.shadow.camera, sunBox);
  scene.add(sun, sun.target);

  // what the sunlit patches throw back: the living-room floor, the bed, the kids' floor
  const bounces = [[1.3, 0.9, 2.0, 1.2], [1.6, 1.0, 7.7, 0.9], [5.9, 0.9, 12.6, 0.8]].map(([x, y, z, power]) => {
    const light = new THREE.PointLight(0xff9558, 0, 5, 2);
    light.position.set(x, y, z);
    root.add(light);
    return [light, power];
  });

  // A dim procedural dawn for image-based fill and for reflections in glass, glaze and brass.
  {
    const pmrem = new THREE.PMREMGenerator(renderer), env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { sd: { value: new THREE.Vector3(-1, 0.10, -0.12).normalize() } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 sd;
        void main(){ vec3 n = normalize(d);
          vec3 c = mix(vec3(.30,.20,.20), vec3(.06,.09,.22), smoothstep(-.05,.55,n.y));
          c = mix(vec3(.07,.05,.04), c, smoothstep(-.35,.0,n.y));
          float s = max(dot(n, sd), 0.);
          c += vec3(4.,1.7,.5) * pow(s, 10.) + vec3(.8,.35,.15) * pow(s, 2.5);
          gl_FragColor = vec4(c, 1.); }`,
    })));
    scene.environment = pmrem.fromScene(env, 0.03).texture;
    scene.environmentIntensity = 0.3;
    pmrem.dispose();
  }

  // ---------- the shell ----------
  // The outline of the home, going round from the south-east corner.
  const footprint = [[0, 0], [XE, 0], [XE, ZK], [XB, ZK], [XB, ZH2], [XH2, ZH2], [XH2, ZN], [0, ZN], [0, ZM], [XH, ZM], [XH, ZL], [0, ZL]];
  const outline = flip => new THREE.Shape(footprint.map(([x, z]) => new THREE.Vector2(x, flip ? -z : z)));
  const floor = add(new THREE.ShapeGeometry(outline(true)), mat(0xffffff, plankTex, { roughness: 0.55, bumpMap: plankTex, bumpScale: 0.4 }), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const base = add(new THREE.ExtrudeGeometry(outline(true), { depth: 0.3, bevelEnabled: false }), mat(0x2a2326), 0, -0.302, 0);
  base.rotation.x = -Math.PI / 2;
  base.castShadow = false;
  const bathFloor = add(new THREE.PlaneGeometry(XE - XB, ZN - ZM), mat(0xffffff, tileTex((XE - XB) / 0.6, (ZN - ZM) / 0.6), { roughness: 0.25 }), (XB + XE) / 2, 0.003, (ZM + ZN) / 2);
  bathFloor.rotation.x = -Math.PI / 2;
  bathFloor.castShadow = false;
  const ceiling = add(new THREE.ShapeGeometry(outline(false)), mat(0xfffaf4, null, { roughness: 1, shadowSide: THREE.DoubleSide }), 0, H, 0);
  ceiling.rotation.x = Math.PI / 2;

  // Outer walls are single inward-facing sheets: they vanish when seen from
  // behind, yet still block the sun, so light only enters through the windows.
  // openings: [left, right, bottom, top] in the wall's own x; a bottom of 0 is a doorway.
  const wallMat = mat(0xffffff, plasterTex, { roughness: 1, shadowSide: THREE.DoubleSide, bumpMap: plasterTex, bumpScale: 0.5 });
  function wall(width, openings, x, z, rotY, material = wallMat) {
    const s = new THREE.Shape(), doors = openings.filter(o => o[2] === 0).sort((a, b) => a[0] - b[0]);
    s.moveTo(-width / 2, 0);
    for (const [a, b, , top] of doors) { s.lineTo(a, 0); s.lineTo(a, top); s.lineTo(b, top); s.lineTo(b, 0); }
    s.lineTo(width / 2, 0); s.lineTo(width / 2, H); s.lineTo(-width / 2, H); s.closePath();
    for (const [a, b, y0, y1] of openings.filter(o => o[2] > 0)) {
      const hole = new THREE.Path();
      hole.moveTo(a, y0); hole.lineTo(a, y1); hole.lineTo(b, y1); hole.lineTo(b, y0); hole.closePath();
      s.holes.push(hole);
    }
    const m = add(new THREE.ShapeGeometry(s), material, x, 0, z);
    m.rotation.y = rotY;
  }
  // An outer wall from a to b along x (at z = at) or along z (at x = at); `inward` is the
  // side the room is on (+1 or -1). Openings are given in plan coordinates along the wall.
  function outer(axis, at, a, b, inward, openings = [], material) {
    const mid = (a + b) / 2;
    const rotY = axis === 'x' ? (inward > 0 ? 0 : Math.PI) : (inward > 0 ? Math.PI / 2 : -Math.PI / 2);
    const local = v => axis === 'x' ? (inward > 0 ? v - mid : mid - v) : (inward > 0 ? mid - v : v - mid);
    const ops = openings.map(([p, q, y0, y1]) => [Math.min(local(p), local(q)), Math.max(local(p), local(q)), y0, y1]);
    wall(Math.abs(b - a), ops, axis === 'x' ? mid : at, axis === 'x' ? at : mid, rotY, material);
  }
  outer('x', 0, 0, XE, 1, [[YARD_DOOR[0], YARD_DOOR[1], 0, DOOR_H]]);   // south: the kitchen and the sofa; the back door
  outer('z', XE, 0, ZK, -1);                                       // west
  outer('x', ZK, XB, XE, -1);                                      // the kids' room, north
  outer('z', XB, ZH2, ZK, 1, [KIDS_WIN]);                          // the kids' room, east, over the courtyard
  outer('x', ZH2, XH2, XB, -1);                                    // the little hall, north
  outer('z', XH2, ZN, ZH2, 1);                                     // the little hall, east
  outer('x', ZN, 0, XH2, -1);                                      // the main bedroom, north
  outer('z', 0, ZM, ZN, 1, [BED_WIN]);                             // the main bedroom, east: the window over the bed
  outer('x', ZM, 0, XH, 1);                                        // the main bedroom, south
  outer('z', XH, ZL, ZM, 1);                                       // the hallway, east
  outer('x', ZL, 0, XH, -1);                                       // the living room, north (behind the TV)
  outer('z', 0, 0, ZL, 1, [LIVING_WIN]);                           // the living room, east

  // Inner walls: real blocks. Where one is cut off (its top, and any end that meets
  // an outer wall) it shows the dark section colour, as in an architect's cut-away model.
  const inner = mat(0xffffff, plasterTex, { roughness: 1 }), cut = mat(0x3b3036, null, { roughness: 1 });
  const meterUV = (geo, w, h, d) => {                     // a box's UVs in metres, face by face (+x -x +y -y +z -z)
    const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0], uv.getY(k) * dims[f][1]); }
    return geo;
  };
  const block = (x0, x1, z0, z1, ends = '', y0 = 0, y1 = H) => {
    const faces = ['+x', '-x', '+y', '-y', '+z', '-z'].map(k => (k === '+y' ? y1 >= H : ends.includes(k)) ? cut : inner);
    return add(meterUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), x1 - x0, y1 - y0, z1 - z0), faces, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  };
  function partition(axis, at, from, to, doors = [], ends = '', t = T) {
    const lo = axis === 'x' ? '-x' : '-z', hi = axis === 'x' ? '+x' : '+z';
    const piece = (p, q, y0, e) => axis === 'x' ? block(p, q, at - t / 2, at + t / 2, e, y0) : block(at - t / 2, at + t / 2, p, q, e, y0);
    let a = from;
    for (const [p, q] of doors) {
      piece(a, p, 0, a === from && ends.includes(lo) ? lo : '');
      piece(p, q, DOOR_H, '');
      a = q;
    }
    piece(a, to, 0, (ends.includes(hi) ? hi : '') + (a === from && ends.includes(lo) ? lo : ''));
  }
  partition('z', XB, ZL, ZN, [EN_SUITE]);               // hallway | dining, then bedroom | bathroom
  partition('x', ZM, XH, XE, [HALL_DOOR], '-x+x');      // hallway | bedroom, then dining | bathroom
  partition('x', ZN, XH2, XE, [DOOR5], '-x+x');         // bedroom | little hall, then bathroom | kids' room
  partition('z', XB, ZN, ZH2, [KIDS_DOOR], '+z');       // little hall | kids' room
  // inside the bathroom, thinner: the toilet room's side, and the two walk-in closets
  partition('z', 6.5, 8.3, ZN, [], '', 0.08);
  partition('x', 8.0, 7.6, XE, [], '+x', 0.08);
  partition('z', 7.6, ZM, 6.4, [], '', 0.08);
  partition('z', 7.6, 9.2, ZN, [], '', 0.08);

  // white architraves round every doorway, on both faces
  const trim = paint(P.white);
  function doorTrim(axis, at, [p, q]) {
    for (const s of [-1, 1]) {
      const off = at + s * (T / 2 + 0.01);
      if (axis === 'x') {
        for (const e of [p - 0.035, q + 0.035]) box(0.07, DOOR_H + 0.06, 0.02, trim, e, (DOOR_H + 0.06) / 2, off);
        box(q - p + 0.14, 0.07, 0.02, trim, (p + q) / 2, DOOR_H + 0.035, off);
      } else {
        for (const e of [p - 0.035, q + 0.035]) box(0.02, DOOR_H + 0.06, 0.07, trim, off, (DOOR_H + 0.06) / 2, e);
        box(0.02, 0.07, q - p + 0.14, trim, off, DOOR_H + 0.035, (p + q) / 2);
      }
    }
  }
  doorTrim('x', ZM, HALL_DOOR);
  doorTrim('z', XB, EN_SUITE);
  doorTrim('x', ZN, DOOR5);
  doorTrim('z', XB, KIDS_DOOR);


  // ---------- the view outside ----------
  // Drawn only where a window opening is on screen (stencil), so it never shows
  // around or above the walls.
  const portalMat = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  const throughWindows = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc };
  const outside = new THREE.Group(), townMats = [];
  scene.add(outside);
  hideFromAO.push(outside);
  const sky = {                                                     // set by setSun()
    map: { value: landTex }, uSun: { value: sunDir },
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uLand: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uDisc: { value: 0 }, uTime: { value: 0 },
    uCover: { value: 0 }, uStars: { value: 0 }, uFlash: { value: 0 },          // the sky's feelings: more cloud, stars, lightning
  };
  const eye = 1.4, R = 45, tall = 22 * R / 20, y0 = eye - tall * (1 - LAND.horizon / LAND.h);   // horizon at eye level, most of the backdrop below it
  const pano = new THREE.Mesh(new THREE.CylinderGeometry(R, R, tall, 96, 1, true), new THREE.ShaderMaterial({
    uniforms: sky, side: THREE.BackSide, ...throughWindows,
    vertexShader: `varying vec3 vDir; varying vec2 vUv;
      void main(){ vUv = uv; vDir = (modelMatrix * vec4(position, 1.)).xyz - vec3(0., ${eye.toFixed(1)}, 0.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uSun, uZenith, uHorizon, uGlow, uLand, uCloud; uniform float uDisc, uTime, uCover, uStars, uFlash;
      varying vec3 vDir; varying vec2 vUv;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17., 9.); a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float toSun = max(dot(d, uSun), 0.);
        float sameSide = max(dot(normalize(d.xz), normalize(uSun.xz)), 0.);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(d.y * 2.2 + .02, 0., 1.), .55));
        c += uGlow * (.55 * pow(toSun, 6.) + .9 * pow(toSun, 40.) + .5 * exp(-abs(d.y) * 9.) * pow(sameSide, 3.));
        c += uDisc * vec3(1., .42, .1) * smoothstep(.99988, .99993, dot(d, uSun));          // the sun's disc
        if (d.y > 0.) {                                                                      // clouds, on a flat layer overhead
          vec2 cp = d.xz / (d.y + .12) * 1.4 + vec2(uTime * .012, uTime * .004);             // drifting on the wind
          float dens = fbm(cp), cover = smoothstep(.5 - uCover, .74 - uCover * .6, dens);
          float thin = clamp((dens - fbm(cp + normalize(uSun.xz) * .35)) * 3. + .5, 0., 1.); // less cloud towards the sun = lit side
          vec3 cl = mix(uCloud * .3, uCloud * 1.5 + uGlow * .7 * pow(toSun, 2.), thin);
          cl += uGlow * 1.4 * pow(toSun, 12.) * (1. - cover * .5);                           // edges catch fire near the sun
          c = mix(c, cl, cover * smoothstep(0., .1, d.y) * .92);
          vec2 sp = floor(d.xz / (d.y + .15) * 90.);                                         // stars, when the sky is sleepy
          float tw = .6 + .4 * sin(uTime * 2. + hash(sp + 3.) * 30.);
          c += uStars * step(.993, hash(sp)) * tw * (1. - cover) * smoothstep(.05, .3, d.y) * vec3(1., .95, .8);
        }
        c += uFlash * vec3(.75, .75, 1.);                                                    // lightning
        vec4 t = texture2D(map, vUv);                                                        // the land, in front of all that
        gl_FragColor = vec4(mix(c, t.rgb * uLand * (1. + 1.5 * pow(sameSide, 4.)), t.a), 1.);
      }`,
  }));
  pano.position.y = y0 + tall / 2;
  pano.renderOrder = -1;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(R, 64), new THREE.MeshBasicMaterial({ ...throughWindows }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = y0;
  ground.renderOrder = -1;
  outside.add(pano, ground);

  // A fairytale castle across the valley, where the town used to be: towers with
  // pointed slate roofs on a rocky crag above a lake, a smaller keep to the south,
  // and windows glowing warm. It stands north and south of due east, so the sun
  // still comes up between them. Real geometry (world coordinates here: east is
  // -x, south is -z), so it shifts as you move. It is laid out at a 1 : 1.6 scale,
  // then moved out to about 30 m, inside the backdrop's 45 m.
  {
    const seenThrough = m => Object.assign(m, throughWindows);
    // Out of doors the whole sky lights a wall, far more than it lights our rooms.
    // That open-air skylight is given to these materials as a glow that setSun() raises with the dawn.
    const openAir = (map, tint) => {
      const m = seenThrough(new THREE.MeshStandardMaterial({ map, color: tint, roughness: 1, emissiveMap: map, emissive: 0x000000 }));
      townMats.push([m, new THREE.Color(tint)]);
      return m;
    };
    const stone = openAir(stoneTex, 0xf0ebe2), rock = openAir(null, 0x8a8474), slate = openAir(null, 0x5c6c96);
    const lit = seenThrough(new THREE.MeshBasicMaterial({ color: 0xffc06a }));
    const water = seenThrough(new THREE.MeshStandardMaterial({ color: 0x2f4a6c, roughness: 0.12, metalness: 0.3, emissive: 0x000000 }));
    townMats.push([water, new THREE.Color(0x5a7fa8)]);
    const castle = new THREE.Group(), K = 1.6;
    castle.scale.setScalar(K);
    castle.position.set(-8, -6, 0);
    outside.add(castle);
    const put = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); castle.add(o); return o; };
    // a rocky crag rising from the valley floor to `top`
    const floor = (y0 - castle.position.y) / K;
    const crag = (x, z, sx, top, sz) => put(new THREE.DodecahedronGeometry(1, 1), rock, x, (top + floor) / 2, z).scale.set(sx, (top - floor) / 2, sz);
    // lit slit windows on the side facing us (+x)
    const windows = (x, z, w, y0, y1, n) => {
      for (let i = 0; i < n; i++) put(new THREE.PlaneGeometry(w * 0.18, w * 0.4), lit, x, y0 + (y1 - y0) * (i + 0.5) / n, z).rotation.y = Math.PI / 2;
    };
    function tower(x, z, r, base, h, roof) {
      put(new THREE.CylinderGeometry(r, r * 1.06, h, 24), stone, x, base + h / 2, z);
      put(new THREE.CylinderGeometry(r * 1.14, r * 1.14, 0.4, 24), stone, x, base + h + 0.2, z);       // the corbelled lip
      put(new THREE.ConeGeometry(r * 1.28, roof, 24), slate, x, base + h + 0.4 + roof / 2, z);
      windows(x + r + 0.03, z, r * 2, base + h * 0.35, base + h * 0.92, 3);
    }
    function hall(x, z, w, d, base, h) {                                               // w across (x), d along (z)
      put(new THREE.BoxGeometry(w, h, d), stone, x, base + h / 2, z);
      const gable = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.15, 0), new THREE.Vector2(w / 2 + 0.15, 0), new THREE.Vector2(0, w * 0.75)]);
      put(new THREE.ExtrudeGeometry(gable, { depth: d + 0.3, bevelEnabled: false }).translate(0, 0, -d / 2 - 0.15), slate, x, base + h, z);
      for (let i = 0; i < Math.floor(d / 1.1); i++) windows(x + w / 2 + 0.03, z - d / 2 + 0.55 + i * 1.1, 1.6, base + h * 0.35, base + h * 0.8, 2);
    }
    function wall(x, z0, z1, base, h) {                                                // a curtain wall with battlements
      put(new THREE.BoxGeometry(0.7, h, z1 - z0), stone, x, base + h / 2, (z0 + z1) / 2);
      for (let z = z0 + 0.25; z < z1 - 0.2; z += 0.7) put(new THREE.BoxGeometry(0.7, 0.45, 0.35), stone, x, base + h + 0.22, z);
    }
    // the main castle, north of east, seen from the bedroom and kids' windows
    crag(-16, 6, 5.5, -3.2, 8);
    hall(-16.2, 6.2, 4, 7, -3.5, 4.5);
    tower(-14, 10.6, 1.3, -3.5, 11, 4.6);                                              // the great tower
    tower(-18, 10.2, 1.0, -3.5, 8, 3.6);
    tower(-13.6, 2.3, 0.9, -3.5, 7, 3.3);
    tower(-17.6, 2.6, 0.8, -3.5, 6, 3.0);
    tower(-15.7, 6.6, 0.55, 1.6, 5.5, 2.8);                                            // a slender spire from the hall roof
    wall(-13.4, 3.1, 9.5, -3.5, 3.2);
    // a smaller keep to the south of east, seen from the living room
    crag(-15, -11, 4.5, -3.6, 5);
    hall(-15.2, -11, 3, 4, -4, 3.5);
    tower(-13.5, -8.8, 0.9, -4, 7, 3.2);
    tower(-16, -13.4, 1.1, -4, 9.5, 4.2);
    wall(-13.2, -12.8, -9.6, -4, 2.6);
    // Our garden: a lawn all round the house out to a hedge at the hilltop's edge, a few
    // round trees, and the neighbours' cottages along the hill. Past the hedge the land
    // drops away, so only the tops of the castle's crags show above it.
    {
      const lawnTex = tex(256, 256, (g, s) => {
        g.fillStyle = '#86c96e'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 3000; i++) { g.fillStyle = rand() < 0.5 ? 'rgba(60,120,60,0.25)' : 'rgba(210,245,170,0.25)'; g.fillRect(rand() * s, rand() * s, 1.5, 4); }
        for (let i = 0; i < 6; i++) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(rand() * s, rand() * s, 2, 0, Math.PI * 2); g.fill(); }
      }, 24, 24);
      const lawn = new THREE.Mesh(new THREE.CircleGeometry(29.5, 80), openAir(lawnTex, 0xffffff));
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.y = -0.02;
      lawn.renderOrder = -1;
      outside.add(lawn);
      const hedgeMat = openAir(null, 0x4f8a4e), leafMat = openAir(null, 0x6aa95c), trunkMat = openAir(null, 0x8a6a50);
      const hedge = new THREE.Mesh(new THREE.CylinderGeometry(29, 29, 1.1, 128, 1, true), hedgeMat);
      hedge.position.y = 0.53;
      hedge.material.side = THREE.DoubleSide;
      outside.add(hedge);
      const at = (o, a, r, y = 0) => { o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); outside.add(o); return o; };
      // round trees, kept off the line to the sunrise (due east is -x: angle PI)
      for (const [a, r, s] of [[1.9, 20, 1.4], [2.5, 22, 1.6], [3.95, 21, 1.5], [3.55, 19, 1.2], [1.3, 21, 1.6], [0.6, 20, 1.4], [5.65, 26, 1.7], [5.9, 19.5, 1.3]]) {
        at(new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 1.6 * s, 8), trunkMat), a, r, 0.8 * s);
        at(new THREE.Mesh(new THREE.SphereGeometry(1.1 * s, 16, 12), leafMat), a, r, 2.1 * s);
      }
      // two cottages along the hilltop, north-east and south-east
      const wallM = openAir(sidingTex, 0xfff4e8), roofM = openAir(shingleTex, 0xc8d8f0);
      for (const [a, r, rot] of [[2.15, 22, 0.5], [3.9, 23, -0.6]]) {
        const c = at(new THREE.Group(), a, r);
        c.rotation.y = rot;
        const body = new THREE.Mesh(new THREE.BoxGeometry(4, 2.6, 3), wallM);
        body.position.y = 1.3;
        const gable = new THREE.Shape([new THREE.Vector2(-1.8, 0), new THREE.Vector2(1.8, 0), new THREE.Vector2(0, 1.6)]);
        const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: 4.4, bevelEnabled: false }), roofM);
        roof.rotation.y = Math.PI / 2;
        roof.position.set(-2.2, 2.6, 0);
        const lit = (x, z, ry) => { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.8), seenThrough(new THREE.MeshBasicMaterial({ color: 0xffc06a }))); w.position.set(x, 1.5, z); w.rotation.y = ry; c.add(w); };
        lit(-0.9, 1.51, 0); lit(0.9, 1.51, 0); lit(-0.9, -1.51, Math.PI); lit(0.9, -1.51, Math.PI);
        c.add(body, roof);
      }
    }
    // the lake below, catching the sky
    put(new THREE.CircleGeometry(9, 48), water, -15, -9.8, 0).rotation.x = -Math.PI / 2;

    // Our own house, seen across the courtyard from the kids' window: the outside
    // faces of the main bedroom and the little hall, clapboard from the lawn up to the
    // eaves, with the edge of the pink roof hanging over them.
    const eaveMat = openAir(shingleTex, 0xffffff), fascia = openAir(null, 0xfdf6f0);
    const outFace = (w, x, z, rotY) => {
      const h = H + 0.2, t = sidingTex.clone();
      t.needsUpdate = true;
      t.repeat.set(w, h);
      const f = new THREE.Group();
      f.position.set(x, 0, z);
      f.rotation.y = rotY;
      root.add(f);
      hideFromAO.push(f);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), openAir(t, 0xffffff));
      m.position.y = h / 2;
      const board = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.16, 0.04), fascia);
      board.position.set(0, h + 0.02, 0.42);
      const eave = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.5, 1.2), eaveMat);
      eave.position.set(0, h + 0.35, -0.07);
      eave.rotation.x = -1.05;
      f.add(m, board, eave);
    };
    outFace(XH2, XH2 / 2, ZN + 0.002, 0);                          // the bedroom's north face
    outFace(ZH2 - ZN, XH2 - 0.002, (ZN + ZH2) / 2, -Math.PI / 2);  // the hall's east face
    outFace(XB - XH2, (XH2 + XB) / 2, ZH2 + 0.002, 0);             // the hall's north face
  }


  // ---------- windows ----------
  function paneGeo(pw, ph) {
    const b = 0.022, a = pw / 2 - b, c = ph / 2 - b, s = new THREE.Shape();
    s.moveTo(-a, -c); s.lineTo(a, -c); s.lineTo(a, c); s.lineTo(-a, c); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelSize: b, bevelThickness: 0.007, bevelSegments: 1 });
    geo.translate(0, 0, -0.002);
    return geo;
  }

  // A two-leaf wooden casement, three bevelled panes per leaf, with a handle on each leaf.
  // Returns its two hinges, [group, side]: side * angle swings a leaf into the room.
  function casement(w, h, parent) {
    const hinges = [];
    const f = 0.05, st = 0.045, mu = 0.024;
    for (const s of [-1, 1]) {
      box(w, f, 0.07, frameWood, 0, s * (h - f) / 2, 0, parent);
      box(f, h - 2 * f, 0.07, frameWood, s * (w - f) / 2, 0, 0, parent);
    }
    const iw = w - 2 * f, ih = h - 2 * f, lw = iw / 2;
    const pw = lw - 2 * st, ph = (ih - 2 * st - 2 * mu) / 3;
    const geo = paneGeo(pw, ph);
    for (const s of [-1, 1]) {
      const hinge = group(s * iw / 2, 0, 0.012, 0, parent);
      hinges.push([hinge, s]);
      const leaf = group(-s * lw / 2, 0, 0, 0, hinge);
      for (const t of [-1, 1]) {
        box(st, ih, 0.045, frameWood, t * (lw - st) / 2, 0, 0, leaf);
        box(pw, st, 0.045, frameWood, 0, t * (ih - st) / 2, 0, leaf);
      }
      for (let i = -1; i <= 1; i++) {
        const pane = new THREE.Mesh(geo, glass);
        pane.position.y = i * (ph + mu);
        leaf.add(pane);
        hideFromAO.push(pane);
        if (i < 1) box(pw, mu, 0.035, frameWood, 0, (i + 0.5) * (ph + mu), 0, leaf);
      }
      // handle: iron plate fixed to the stile, a short stem, then the brass knob
      const hx = -s * (lw - st) / 2, face = 0.0225;
      box(0.026, 0.15, 0.008, iron, hx, -0.05, face + 0.004, leaf);
      cyl(0.006, 0.006, 0.035, iron, hx, -0.05, face + 0.0255, leaf).rotation.x = Math.PI / 2;
      ball(0.019, brass, hx, -0.05, face + 0.053, leaf, 1, 1, 0.8);
    }
    return hinges;
  }

  // tie: the edge (-1 or +1) a tie-back gathers the curtain towards, or 0 to let it hang straight
  function curtain(width, height, material, tie = 0) {
    const geo = new THREE.PlaneGeometry(width, height, 80, tie ? 30 : 1), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), z = 0.028 * Math.sin(x / width * Math.PI * 9);
      if (tie) {
        const up = p.getY(i) / height + 0.5, pinch = Math.exp(-(((up - 0.42) / 0.2) ** 2)) * 0.72;
        x = x * (1 - pinch) + tie * width / 2 * pinch;
        z *= 1 + pinch * 0.8;
      }
      p.setX(i, x);
      p.setZ(i, z);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  // The breeze. Curtains are pinned at the rod and free at the hem; when their
  // window is open the wind comes in swells, pushing them into the room and
  // letting them fall back. Each window has its own `gate` (0 shut, 1 open). The
  // same motion is applied wherever the curtains are drawn (colour, shadow, and
  // the depth map the light beams use).
  const wind = { uTime: { value: 0 }, uWind: { value: 0 } };
  const blown = (material, gate) => {
    material.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, wind, { uGate: gate });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime, uWind, uGate;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float gust = uWind * uGate;
          float hang = 1. - uv.y, free = hang * hang;
          float swell = .55 + .45 * sin(uTime * .6) * sin(uTime * .23 + 1.3);
          float ripple = .5 + .5 * sin(uTime * 1.7 - hang * 3.2 + position.x * 5.);
          transformed.z += gust * free * swell * (.09 + .06 * ripple);
          transformed.x += gust * free * .035 * sin(uTime * 1.1 + hang * 4.);
          transformed.y += gust * free * swell * .02;`);
    };
    material.customProgramCacheKey = () => 'blown';
    return material;
  };
  const windCurtains = [];
  // a window's curtain fabric, with its shadow and beam-mask twins, all moving with its gate
  const breezeKit = map => {
    const gate = { value: 0 };
    return {
      gate,
      mat: blown(new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide }), gate),
      depth: blown(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), gate),
      mask: blown(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), gate),
    };
  };

  // A window set `depth` metres into the wall, with an iron rod and a pair of curtains.
  // `open` = [left, right]: how far each leaf swings in when it is open.
  function windowUnit(w, depth, x, z, rotY, curtainMap, curtainBottom, isOpen, open, tied, y0 = Y0, y1 = Y1) {
    const h = y1 - y0, g = group(x, (y0 + y1) / 2, z, rotY);
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(w, h), portalMat);
    portal.renderOrder = -2;
    g.add(portal);
    hideFromAO.push(portal);
    // the reveal: plaster cheeks and head, a stone sill
    const plaster = mat(0xffffff, stuccoTex, { roughness: 1, shadowSide: THREE.DoubleSide });
    const sillStone = mat(0xe6dcc4, null, { roughness: 0.9, shadowSide: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const cheek = add(new THREE.PlaneGeometry(depth, h), plaster, s * w / 2, 0, -depth / 2, g);
      cheek.rotation.y = -s * Math.PI / 2;
      const lid = add(new THREE.PlaneGeometry(w, depth), s < 0 ? sillStone : plaster, 0, s * h / 2, -depth / 2, g);
      lid.rotation.x = s * Math.PI / 2;
    }
    box(w + 0.1, 0.035, 0.06, stone, 0, -h / 2 - 0.0175, 0.03, g);          // sill nosing
    const frame = group(0, 0, -depth + 0.035, 0, g), hinges = casement(w, h, frame), kit = breezeKit(curtainMap);

    const rodY = h / 2 + 0.12, rodLen = w + 0.56, yb = curtainBottom - (y0 + y1) / 2;
    cyl(0.011, 0.011, rodLen, iron, 0, rodY, 0.09, g).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) {
      ball(0.024, iron, s * rodLen / 2, rodY, 0.09, g);
      box(0.012, 0.012, 0.09, iron, s * (w / 2 + 0.2), rodY, 0.045, g);
      const c = curtain(0.32, rodY - yb, kit.mat, tied ? s : 0);
      c.position.set(s * (w / 2 + 0.09), (rodY + yb) / 2, 0.09);
      g.add(c);
      if (tied) {                                  // the tie-back band
        const band = add(new THREE.TorusGeometry(0.035, 0.01, 8, 24), brass, s * (w / 2 + 0.09 + 0.16 * 0.72), yb + 0.42 * (rodY - yb), 0.09, g);
        band.rotation.x = Math.PI / 2;
        band.scale.set(1, 1.6, 1);
      }
      c.customDepthMaterial = kit.depth;
      c.userData.mask = kit.mask;
      windCurtains.push(c);
    }
    // the squirrel can open and shut it; open, the breeze gets in
    switchable(frame, 'window', k => {
      for (const [hinge, side] of hinges) hinge.rotation.y = side * k * open[side < 0 ? 0 : 1];
      kit.gate.value = k;
    }, { on: isOpen, speed: 1.2, reach: 1.3 });
    return g;
  }

  // ---------- window placements: all three face east ----------
  const sheerMap = linenTex('#fbe1e8', '#e9b3c3', 3, 10), dottyMap = dotsTex('#fbd3df', '#ffffff', 3, 8);
  const DEEP = 0.3;                                                     // old stone walls: windows sit back in them
  const [lz0, lz1, ly0, ly1] = LIVING_WIN, [bz0, bz1, by0, by1] = BED_WIN, [kz0, kz1, ky0, ky1] = KIDS_WIN;
  windowUnit(lz1 - lz0, DEEP, 0, (lz0 + lz1) / 2, Math.PI / 2, sheerMap, 0.8, true, [1.4, 1.3], false, ly0, ly1);    // living room: open, with the breeze
  windowUnit(bz1 - bz0, DEEP, 0, (bz0 + bz1) / 2, Math.PI / 2, sheerMap, 1.25, false, [1.3, 1.3], true, by0, by1);   // over the bed
  windowUnit(kz1 - kz0, DEEP, XB, (kz0 + kz1) / 2, Math.PI / 2, dottyMap, 0.3, false, [1.3, 1.3], true, ky0, ky1);   // the kids' room


  // ---------- small shared pieces ----------
  const heartShape = k => {
    const s = new THREE.Shape();
    s.moveTo(0, -0.5 * k);
    s.bezierCurveTo(-0.15 * k, -0.35 * k, -0.55 * k, -0.1 * k, -0.5 * k, 0.18 * k);
    s.bezierCurveTo(-0.45 * k, 0.48 * k, -0.08 * k, 0.5 * k, 0, 0.25 * k);
    s.bezierCurveTo(0.08 * k, 0.5 * k, 0.45 * k, 0.48 * k, 0.5 * k, 0.18 * k);
    s.bezierCurveTo(0.55 * k, -0.1 * k, 0.15 * k, -0.35 * k, 0, -0.5 * k);
    return s;
  };
  const starShape = (r, inner = 0.5) => {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? r * inner : r;
      i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    return s;
  };
  // a plump shape cut from a flat outline, standing up and facing +z
  const puffed = (shape, depth, bevel) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 24 });
    g.center();
    return g;
  };
  // a chest of drawers built facing +z, then turned into place
  function drawers(w, h, d, rows, cols, x, z, rotY, body, front) {
    const g = group(x, 0, z, rotY), foot = 0.07;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.022, 0.014, foot, gold, sx * (w / 2 - 0.06), foot / 2, sz * (d / 2 - 0.06), g);
    soft(w, h - foot, d, 0.03, body, 0, foot + (h - foot) / 2, 0, g);
    const cw = w / cols, rh = (h - foot - 0.05) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const dx = (c + 0.5) * cw - w / 2, dy = foot + 0.025 + (r + 0.5) * rh;
      soft(cw - 0.04, rh - 0.035, 0.02, 0.008, front, dx, dy, d / 2 + 0.006, g);
      ball(0.016, gold, dx, dy, d / 2 + 0.025, g);
    }
    return g;
  }
  const book = (w, h, d, color, x, y, z, rotY, parent) => {
    const b = group(x, y, z, rotY, parent);
    box(w, h, d, paint(color), 0, h / 2, 0, b);
    box(w - 0.012, h - 0.012, d - 0.006, cream, 0.004, h / 2, 0, b);
    return b;
  };
  const portraitMats = [];                                 // the prints and posters: in the magic house they are moving portraits
  function picture(map, w, h, border, frameMat, parent) {
    flat(w + border * 2, h + border * 2, frameMat, 0, 0, 0, parent);
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
    flat(w, h, m, 0, 0, 0.003, parent);
    if (map.image && map.image.width === 512 && (map.image.height === 666 || map.image.height === 682)) portraitMats.push([m, map]);
  }
  // a pastel lampshade (lamps are off: it is sunrise)
  const shadeMat = (color, map) => new THREE.MeshStandardMaterial({ color, map, emissiveMap: map, emissive: 0x000000, roughness: 0.9, side: THREE.DoubleSide });
  const bulbMat = () => new THREE.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0x000000, roughness: 0.3 });

  // ---------- lamps you can click ----------
  // Every lamp starts off. Each one's light exists from the start at zero brightness,
  // so switching it on never makes the shaders rebuild; a click only sets numbers.
  // An invisible cylinder around each lamp is what the click actually hits.
  const lamps = [];
  function lamp(x, y, z, { hit: [r, h], shades, bulb, power, distance = 5 }) {
    const light = new THREE.PointLight(0xffb978, 0, distance, 2);
    light.position.set(x, y, z);
    root.add(light);
    const proxy = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), new THREE.MeshBasicMaterial({ visible: false }));
    proxy.position.set(x, h / 2, z);
    root.add(proxy);
    const entry = { light, proxy, shades, bulb, power, on: false };
    lamps.push(entry);
    return entry;
  }
  function setLamp(l, on) {
    l.on = on;
    if (l.switch) { l.switch.on = on; l.switch.k = on ? 1 : 0; }   // a click and the squirrel agree on whether it is on
    l.light.intensity = on ? l.power : 0;
    for (const m of l.shades) { m.emissive.setRGB(1, 0.72, 0.45); m.emissiveIntensity = on ? 0.9 : 0; }
    l.bulb.emissive.setRGB(1, 0.8, 0.55);
    l.bulb.emissiveIntensity = on ? 8 : 0;
  }
  function potPlant(x, y, z, potR, potH, potMat, leaves, leafLen, spread) {
    const g = group(x, y, z);
    add(turn([[0, 0], [potR * 0.78, 0], [potR, potH * 0.92], [potR * 1.04, potH], [potR * 0.92, potH]], 32), potMat, 0, 0, 0, g);
    cyl(potR * 0.9, potR * 0.9, 0.01, mat(0x5a4636), 0, potH - 0.012, 0, g);
    const up = new THREE.Vector3(0, 1, 0), list = [];
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.39996, tilt = 0.25 + (i % 3) * spread, len = leafLen * (0.75 + rand() * 0.4);
      const dir = new THREE.Vector3(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a));
      const at = new THREE.Vector3(0, potH, 0).addScaledVector(dir, len * 0.55);
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir).multiply(new THREE.Quaternion().setFromAxisAngle(up, a));
      list.push(new THREE.Matrix4().compose(at, q, new THREE.Vector3(len * 0.32, len / 2, len * 0.05)));
    }
    scatter(new THREE.SphereGeometry(1, 14, 10), leafGreen, list, g);
    return g;
  }
  // (no longer used: there are no rabbits in the house)
  function bunnyToy(x, y, z, rotY, fur, k = 1) {
    const g = group(x, y, z, rotY), plush = [];
    const part = (r, m, px, py, pz, sx = 1, sy = 1, sz = 1, rz = 0) => {
      const p = add(new THREE.SphereGeometry(r, 20, 14), m, px * k, py * k, pz * k, g);
      p.scale.set(sx * k, sy * k, sz * k);
      p.rotation.z = rz;
      if (m === fur) plush.push(p);
      return p;
    };
    part(1, fur, 0, 0.1, 0, 0.1, 0.11, 0.09);                         // body
    part(1, fur, 0, 0.24, 0.015, 0.085, 0.08, 0.08);                  // head
    for (const s of [-1, 1]) {
      part(1, fur, s * 0.04, 0.36, 0, 0.024, 0.075, 0.016, -s * 0.18);   // ears
      part(1, paint(0xf7b7c6), s * 0.042, 0.36, 0.012, 0.012, 0.055, 0.006, -s * 0.18);
      part(1, fur, s * 0.05, 0.03, 0.06, 0.035, 0.028, 0.045);         // feet
      part(0.011, paint(0x2a1e22), s * 0.03, 0.255, 0.088);            // eyes
    }
    part(0.012, paint(0xf59ab2), 0, 0.235, 0.094);                    // nose
    part(0.03, fur, 0, 0.09, -0.09);                                  // tail
    fluff(plush, { length: 0.008 * k, layers: 10, strand: 0.002 * k, droop: 0.1, shade: 0.7 });
    return g;
  }

  // a little pointed wizard hat for a toy, shown only in the magic house
  const plushHats = [];
  function wizardHat(r, parent, x, y, z, tilt = 0.15) {
    const h = new THREE.Group();
    h.position.set(x, y, z); h.rotation.set(-0.1, 0, tilt);
    const purple = mat(0x5b3a9c, null, { roughness: 0.8 }), goldH = mat(0xe8c45a, null, { roughness: 0.4, metalness: 0.5 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.5, r * 1.5, r * 0.12, 24), purple);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, r * 2.6, 24), purple); cone.position.y = r * 1.3;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, r * 0.3, 24, 1, true), goldH); band.position.y = r * 0.2;
    const star = new THREE.Mesh(new THREE.SphereGeometry(r * 0.18, 8, 6), goldH); star.position.set(0, r * 2.66, 0);
    for (const m of [brim, cone, band, star]) { m.castShadow = true; h.add(m); }
    h.visible = false;
    parent.add(h);
    live.add(h);                                            // kept apart from the toy's merged mesh, so it can come and go
    plushHats.push(h);
    return h;
  }

  // ---------- a kitten plush about 35 cm tall (k = 1) ----------
  // A round cream head with pointed ears, a white face, black eyes, a pink nose, a white
  // flower with a yellow centre by one ear, a pink body, cream paws and white feet.
  function kittyToy(x, y, z, rotY, k = 1, parent = root) {
    const g = group(x, y, z, rotY, parent), plush = [];
    const pink = mat(0xf7a8c4, null, { roughness: 1 }), white = mat(0xfffafa, null, { roughness: 1 });
    const black = mat(0x231a1d, null, { roughness: 0.3 }), yellow = mat(0xf6cf3a, null, { roughness: 0.6 }), kfur = mat(0xfff0e2, null, { roughness: 1 }), kpink = mat(0xf28ba0, null, { roughness: 0.5 });
    const part = (r, m, px, py, pz, sx = 1, sy = 1, sz = 1, fur = true) => {
      const p = add(new THREE.SphereGeometry(r, 24, 16), m, px * k, py * k, pz * k, g);
      p.scale.set(sx * k, sy * k, sz * k);
      if (fur) plush.push(p);
      return p;
    };
    for (const s of [-1, 1]) part(1, white, s * 0.042, 0.022, 0.025, 0.036, 0.024, 0.05);       // feet
    part(1, pink, 0, 0.1, 0, 0.075, 0.085, 0.065);                                              // body
    for (const s of [-1, 1]) {
      const arm = part(1, kfur, s * 0.075, 0.115, 0.012, 0.026, 0.05, 0.026);
      arm.rotation.z = s * 0.55;
      part(1, white, s * 0.098, 0.08, 0.02, 0.021, 0.021, 0.021);                               // paws
    }
    const hy = 0.245;
    part(1, kfur, 0, hy, 0, 0.118, 0.1, 0.1);                                                   // the head
    for (const s of [-1, 1]) {                                                                  // pointed ears
      const ear = add(new THREE.ConeGeometry(0.042 * k, 0.075 * k, 20), kfur, s * 0.068 * k, (hy + 0.09) * k, -0.01 * k, g);
      ear.rotation.z = -s * 0.38;
      const inner2 = add(new THREE.ConeGeometry(0.026 * k, 0.05 * k, 16), mat(0xf7b2c4, null, { roughness: 1 }), s * 0.066 * k, (hy + 0.088) * k, 0.006 * k, g);
      inner2.rotation.z = -s * 0.38; inner2.scale.z = 0.5;
    }
    const FX = 0.094, FY = 0.074, FZ = 0.07, fy = hy - 0.02, fz = 0.048;
    part(1, white, 0, fy, fz, FX, FY, FZ);                                                      // face, framed by the hood
    const onFace = (px, py, lift) => {
      const pz = FZ * Math.sqrt(Math.max(0, 1 - (px / FX) ** 2 - (py / FY) ** 2));
      const n = new THREE.Vector3(px / FX ** 2, py / FY ** 2, pz / FZ ** 2).normalize();
      return [new THREE.Vector3(px, fy + py, fz + pz).addScaledVector(n, lift), n];
    };
    const z1 = new THREE.Vector3(0, 0, 1);
    for (const s of [-1, 1]) {
      const [at, n] = onFace(s * 0.034, 0.006, 0.008);
      part(1, black, at.x, at.y, at.z, 0.009, 0.013, 0.005, false).quaternion.setFromUnitVectors(z1, n);
    }
    const [na, nn] = onFace(0, -0.018, 0.008);
    part(1, kpink, na.x, na.y, na.z, 0.011, 0.008, 0.006, false).quaternion.setFromUnitVectors(z1, nn);
    // the flower, on the hood at the foot of her ear
    const fl = group(0.075 * k, (hy + 0.075) * k, 0.055 * k, 0, g);
    fl.rotation.set(-0.45, 0.55, 0);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      add(new THREE.SphereGeometry(0.014 * k, 12, 8), white, Math.cos(a) * 0.017 * k, Math.sin(a) * 0.017 * k, 0, fl).scale.z = 0.45;
    }
    add(new THREE.SphereGeometry(0.009 * k, 12, 8), yellow, 0, 0, 0.005 * k, fl);
    fluff(plush, { length: 0.006 * k, layers: 9, strand: 0.0017 * k, droop: 0.05, shade: 0.78, parent: g });
    wizardHat(0.045 * k, g, 0, (hy + 0.085) * k, -0.005 * k);
    return pickable(g, 'kitty plush', { plush: true });
  }

  // a cushion with a face on it, standing up and leaning back, facing local +z of `parent`
  function faceCushion(map, wd, x, y, z, parent, lean = 0.2) {
    const g = pickable(group(x, y, z, 0, parent), 'kitty cushion');
    const c = add(pillowGeo(wd, wd, 0.12), mat(0xffffff, map), 0, 0, 0, g);
    c.rotation.order = 'YXZ';
    c.rotation.set(-Math.PI / 2 + lean, Math.PI, 0);
    fluff([c], { length: 0.005, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [wd, wd], parent: g });
    return g;
  }

  // A sofa built facing +z, its length along x. Returns the height of the seat and where cushions can sit.
  function sofa(len, depth, x, z, rotY, fabric) {
    const g = group(x, 0, z, rotY), arm = 0.18, backT = 0.2, seatY = 0.3, seatT = 0.14;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.025, 0.017, 0.08, gold, sx * (len / 2 - 0.08), 0.04, sz * (depth / 2 - 0.08), g);
    soft(len, 0.22, depth, 0.06, fabric, 0, 0.19, 0, g);
    soft(len, 0.44, backT, 0.08, fabric, 0, seatY + 0.22, -depth / 2 + backT / 2, g);
    for (const s of [-1, 1]) soft(arm, 0.32, depth, 0.09, fabric, s * (len / 2 - arm / 2), seatY + 0.16, 0, g);
    const inner = len - 2 * arm, n = Math.max(1, Math.round(inner / 0.62)), cw = inner / n, sd = depth - backT;
    for (let i = 0; i < n; i++) {
      const cx = -inner / 2 + (i + 0.5) * cw;
      add(pillowGeo(cw - 0.02, sd - 0.02, seatT), fabric, cx, seatY + seatT * 0.45, -depth / 2 + backT + sd / 2, g);
      const c = add(pillowGeo(cw - 0.04, 0.4, 0.17), fabric, cx, seatY + seatT + 0.19, -depth / 2 + backT + 0.09, g);
      c.rotation.x = -Math.PI / 2 + 0.18;
    }
    return { g, sit: seatY + seatT, front: -depth / 2 + backT + 0.24 };
  }

  // a chair built facing +z, with a rounded back
  function chair(x, z, rotY, color, k = 1) {
    const g = group(x, 0, z, rotY), m = paint(color);
    g.scale.setScalar(k);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = cyl(0.018, 0.013, 0.44, paint(P.white), sx * 0.16, 0.22, sz * 0.16, g);
      leg.rotation.set(-sz * 0.06, 0, sx * 0.06);
    }
    soft(0.42, 0.05, 0.42, 0.02, m, 0, 0.465, 0, g);
    soft(0.36, 0.035, 0.36, 0.015, paint(P.white), 0, 0.505, 0.01, g);                         // seat pad
    for (const sx of [-1, 1]) cyl(0.014, 0.014, 0.34, m, sx * 0.17, 0.66, -0.19, g).rotation.x = -0.12;
    const back = group(0, 0.8, -0.215, 0, g);
    back.rotation.x = -0.12;
    soft(0.42, 0.22, 0.04, 0.02, m, 0, 0, 0, back);
    ball(1, m, 0, 0.1, 0, back, 0.21, 0.07, 0.02);                                            // a rounded top
    return g;
  }

  // clothes on a hanger hanging from (x, y, z): thin across x, `depth` deep along z
  const garmentColors = [0xe8384f, 0x4d9de0, 0xffd23f, 0x5cc777, 0x9b6ee0, 0xff8c3a, 0xffffff, 0x2ec4b6];   // clearly unlike her own pink dress, so a change shows
  // Each cloth is a little copy of the dress the squirrel wears, so what she puts on looks
  // like what hung there: a fitted bodice with the white ribbons crossed over it, a flared
  // skirt scalloped at the hem, and the white frill peeping out beneath, on a gold hanger.
  // One mesh per cloth (its colours are painted on the vertices).
  const dressMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  const hangerGold = new THREE.Color(0xe2bd6b), ribbon = new THREE.Color(0xffffff);
  const tint = (geo, color) => { const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) color.toArray(a, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
  function dressGeo(c, len, depth) {
    const col = new THREE.Color(c), parts = [], wd = Math.min(depth, len * 0.62), bodH = len * 0.36, top = -0.04, waist = top - bodH, hem = -0.035 - len;
    parts.push(tint(new THREE.BoxGeometry(0.008, 0.008, wd * 0.95).translate(0, -0.03, 0), hangerGold));         // the hanger's bar
    // bodice: rounded, a little narrower at the waist
    const bod = new THREE.LatheGeometry([[0.001, 0], [wd * 0.27, 0.01], [wd * 0.31, bodH * 0.45], [wd * 0.36, bodH * 0.9], [wd * 0.2, bodH], [0.001, bodH]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
    parts.push(tint(bod.scale(0.04 / wd, 1, 1).translate(0, waist, 0), col));
    // the crossed white ribbons, on both faces
    for (const sx of [-1, 1]) for (const k of [-1, 1]) {
      const r = new THREE.BoxGeometry(0.003, bodH * 1.05, 0.012).rotateX(k * 0.55).translate(sx * 0.0128, waist + bodH * 0.5, 0);
      parts.push(tint(r, ribbon));
    }
    // skirt: flared, flat front to back, scalloped along the hem
    const flare = (r0, r1, y0, y1, thick, color, amp) => {
      const g = new THREE.LatheGeometry([[r1, 0], [r1 * 0.97, (y1 - y0) * 0.15], [(r0 + r1) / 2, (y1 - y0) * 0.6], [r0, y1 - y0]].map(([r, y]) => new THREE.Vector2(r, y)), 40, 0, Math.PI * 2);
      g.scale(thick / r1, 1, 1);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.001) p.setY(i, amp * Math.abs(Math.sin(p.getZ(i) / r1 * Math.PI * 3.5)));
      g.computeVertexNormals();
      return tint(g.translate(0, y0, 0), color);
    };
    parts.push(flare(wd * 0.3, wd * 0.5, hem + 0.025, waist + 0.004, 0.02, col, 0.02));
    parts.push(flare(wd * 0.47, wd * 0.52, hem, hem + 0.04, 0.023, ribbon, 0.012));                                  // the frill
    return mergeGeometries(parts);
  }
  function garment(c, len, depth, x, y, z, parent) {
    const g = pickable(group(x, y, z, 0, parent), 'clothes', { lay: [0, 0, Math.PI / 2], color: '#' + c.toString(16).padStart(6, '0') });
    add(new THREE.TorusGeometry(0.018, 0.003, 6, 16, Math.PI), gold, 0, 0, 0, g).rotation.y = Math.PI / 2;
    add(dressGeo(c, len, depth), dressMat, 0, 0, 0, g);
    return g;
  }
  // a two-door wardrobe built facing +z: hollow, a rail of clothes inside, doors that open
  function wardrobe(wd, h, d, x, z, rotY, body, doors) {
    const g = group(x, 0, z, rotY), t = 0.025, cy = 0.06 + (h - 0.06) / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.02, 0.015, 0.06, gold, sx * (wd / 2 - 0.06), 0.03, sz * (d / 2 - 0.06), g);
    soft(wd, h - 0.06, t, 0.008, body, 0, cy, -d / 2 + t / 2, g);                                // back
    for (const s of [-1, 1]) soft(t, h - 0.06, d, 0.008, body, s * (wd / 2 - t / 2), cy, 0, g);  // sides
    soft(wd, t, d, 0.008, body, 0, 0.06 + t / 2, 0, g);                                           // floor
    soft(wd, t, d, 0.008, body, 0, h - t / 2, 0, g);                                              // roof
    soft(wd + 0.04, 0.04, d + 0.03, 0.012, body, 0, h + 0.02, 0, g);
    flat(wd - 2 * t, h - 0.06 - 2 * t, paint(0xfde6ee), 0, cy, -d / 2 + t + 0.002, g);              // a blush lining
    cyl(0.01, 0.01, wd - 2 * t, gold, 0, h - 0.17, 0, g).rotation.z = Math.PI / 2;               // the rail
    const clothes = [];
    for (let cx = -wd / 2 + 0.1, i = 0; cx < wd / 2 - 0.08; cx += 0.11, i++) {
      clothes.push(garment(garmentColors[(i * 3 + Math.round(wd * 10)) % garmentColors.length], 0.55 + rand() * 0.3, d - 0.18, cx, h - 0.175, 0, g));
    }
    const hinges = [];
    for (const s of [-1, 1]) {
      const hinge = group(s * wd / 2, 0, d / 2 + 0.006, 0, g), dx = -s * wd / 4;
      hinges.push([hinge, s]);
      soft(wd / 2 - 0.01, h - 0.1, 0.02, 0.008, doors, dx, cy, 0, hinge);
      for (const f of [0.3, 0.7]) soft(wd / 2 - 0.15, (h - 0.2) * 0.33, 0.012, 0.005, body, dx, 0.08 + (h - 0.1) * f, 0.012, hinge);
      ball(0.02, gold, -s * (wd / 2 - 0.05), cy, 0.025, hinge);
      add(new THREE.ShapeGeometry(heartShape(0.07), 16), paint(0xf48fb1), dx, h - 0.14, 0.0115, hinge);
    }
    const it = switchable(g, 'wardrobe', k => { for (const [hinge, s] of hinges) hinge.rotation.y = s * k * 1.8; }, { speed: 1.6, near: hinges.map(([h]) => h) });
    for (const c of clothes) interactables.find(i => i.obj === c).inside = it;   // reachable only with the doors open
    return g;
  }

  // a door leaf hung at (hx, hz), swung open to rotY; its width runs along local +x
  const leafMat = paint(0xf9c9d6), leafPanel = paint(0xfbdde6);
  function doorLeaf(hx, hz, wd, rotY) {
    const g = group(hx, 0, hz, rotY);
    soft(wd - 0.02, DOOR_H - 0.02, 0.04, 0.01, leafMat, wd / 2, DOOR_H / 2, 0, g);
    for (const y of [0.55, 1.4]) for (const s of [-1, 1]) soft(wd - 0.3, 0.6, 0.012, 0.004, leafPanel, wd / 2, y, s * 0.024, g);
    for (const s of [-1, 1]) {
      ball(0.028, gold, wd - 0.1, 1.0, s * 0.045, g);
      const h = add(new THREE.ShapeGeometry(heartShape(0.16), 24), paint(0xf48fb1), wd / 2, 1.88, s * 0.023, g);
      if (s < 0) h.rotation.y = Math.PI;
    }
    return g;
  }
  // each door swings between shut (lying along its wall) and open; they all start open
  const door = (g, shut, open, on = true) => switchable(g, 'door', k => { g.rotation.y = shut + (open - shut) * k; }, { on, speed: 1.4 });
  door(doorLeaf(HALL_DOOR[0] + 0.02, ZM + T / 2, HALL_DOOR[1] - HALL_DOOR[0] - 0.02, 0), 0, -Math.PI / 2 + 0.12);     // swings into the bedroom
  door(doorLeaf(DOOR5[1] - 0.02, ZN - T / 2, DOOR5[1] - DOOR5[0] - 0.02, 0), Math.PI, Math.PI / 2 + 0.12);         // door 5, also into the bedroom, hung on its west side so it folds back beside the desk
  door(doorLeaf(XB + T / 2, KIDS_DOOR[0] + 0.02, KIDS_DOOR[1] - KIDS_DOOR[0] - 0.02, 0), -Math.PI / 2, -0.12);      // into the kids' room

  // a table lamp: a pink gourd base and a dotty shade
  function tableLamp(x, y, z, power, name) {
    const g = group(x, y, z);
    add(turn([[0, 0], [0.06, 0], [0.085, 0.05], [0.08, 0.12], [0.04, 0.18], [0.02, 0.22], [0, 0.22]], 32), paint(0xf7a8c4), 0, 0, 0, g);
    cyl(0.006, 0.006, 0.08, gold, 0, 0.25, 0, g);
    const shade = shadeMat(0xffffff, dotsTex('#ffffff', '#f7b9c8', 4, 1)), bulb = bulbMat();
    add(new THREE.CylinderGeometry(0.1, 0.15, 0.17, 40, 1, true), shade, 0, 0.33, 0, g);
    ball(0.03, bulb, 0, 0.29, 0, g);
    const l = lamp(x, y + 0.3, z, { hit: [0.2, y + 0.42], shades: [shade], bulb, power, distance: 4 });
    l.switch = switchable(g, name, k => setLamp(l, k > 0.5), LIGHT);
  }

  // ---------- living room (top left of the sketch) ----------
  {
    // the kitty rug, the right way up from the TV end
    const rx = 2.6, rz = 2.0, rw = 2.5, rd = 1.8;
    soft(rw, 0.014, rd, 0.007, mat(0xf4a6bf), rx, 0.007, rz).castShadow = false;
    const top = add(new THREE.PlaneGeometry(rw - 0.02, rd - 0.02), mat(0xffffff, rugTex, { roughness: 1 }), rx, 0.0145, rz);
    top.rotation.x = -Math.PI / 2;
    top.castShadow = false;
    fluff([top], { length: 0.01, layers: 8, strand: 0.0035, curl: 0.3, shade: 0.8, uvSize: [rw, rd] });
  }
  {
    // 22: the sofa against the south wall, facing the TV
    const s = sofa(2.0, 0.92, 2.7, 0.5, 0, velvet(0xf7b6c8));
    faceCushion(melodyCushionTex, 0.36, -0.45, s.sit + 0.17, s.front - 0.04, s.g);
    const heart = pickable(group(0.45, s.sit + 0.17, s.front - 0.04, 0, s.g), 'heart cushion');
    add(puffed(heartShape(0.34), 0.05, 0.035), velvet(0xffffff), 0, 0, 0, heart).rotation.x = -0.2;
    // 25: the loveseat under the east window, facing west into the room
    const l = sofa(1.5, 0.88, 0.48, 2.0, Math.PI / 2, velvet(0xfbd3df));
    faceCushion(melodyCushionTex, 0.32, 0.2, l.sit + 0.16, l.front - 0.04, l.g);
    const star = pickable(group(-0.3, l.sit + 0.15, l.front - 0.04, 0, l.g), 'star cushion');
    add(puffed(starShape(0.15, 0.52), 0.05, 0.03), velvet(0xfbe7a6), 0, 0, 0, star).rotation.x = -0.2;
  }
  {
    // 26: the coffee table, a tea set for two and a bowl of strawberries
    const cx = 2.7, cz = 1.75, ty = 0.42;
    slab(1.0, 0.04, 0.56, 0.2, [paint(P.white), paint(P.pink)], cx, ty, cz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.022, 0.015, ty, gold, cx + sx * 0.4, ty / 2, cz + sz * 0.2);
    const t = ty + 0.04;
    for (const [dx, dz] of [[-0.25, 0.08], [0.2, -0.1]]) {
      const cup = pickable(group(cx + dx, t, cz + dz), 'teacup');
      add(turn([[0, 0], [0.06, 0], [0.075, 0.008], [0, 0.008]]), porcelain, 0, 0, 0, cup);
      add(turn([[0, 0], [0.03, 0], [0.042, 0.05], [0.04, 0.055], [0.036, 0.052], [0, 0.01]]), paint(0xf7a8c4), 0, 0.008, 0, cup);
    }
    const bowl = pickable(group(cx + 0.05, t, cz + 0.1), 'bowl of strawberries');
    add(turn([[0, 0], [0.05, 0], [0.09, 0.04], [0.085, 0.045], [0, 0.01]]), porcelain, 0, 0, 0, bowl);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, r = 0.03 + (i % 3) * 0.015;
      ball(1, mat(0xe0324d, null, { roughness: 0.35 }), Math.cos(a) * r, 0.04 + (i % 2) * 0.012, Math.sin(a) * r, bowl, 0.02, 0.024, 0.02);
    }
  }
  {
    // 23 and 24: the TV on its stand against the north wall, facing the sofa, toys tucked underneath
    const g = group(2.45, 0, ZL - 0.23, Math.PI), wd = 1.8, d = 0.42, h = 0.5, body = paint(P.white), front = paint(P.pink);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.02, 0.014, 0.08, gold, sx * (wd / 2 - 0.08), 0.04, sz * (d / 2 - 0.06), g);
    soft(wd, 0.04, d, 0.012, body, 0, h - 0.02, 0, g);
    soft(wd, 0.04, d, 0.012, body, 0, 0.1, 0, g);
    soft(wd - 0.04, h - 0.12, 0.02, 0.006, body, 0, 0.08 + (h - 0.12) / 2 + 0.02, -d / 2 + 0.012, g);
    for (const s of [-1, 1]) {
      const bx = s * (wd / 2 - 0.25);
      soft(0.5, h - 0.1, d, 0.012, body, bx, 0.08 + (h - 0.1) / 2, 0, g);
      for (const y of [0.2, 0.355]) {
        soft(0.46, 0.13, 0.02, 0.008, front, bx, y, d / 2 + 0.004, g);
        ball(0.015, gold, bx, y, d / 2 + 0.02, g);
      }
    }
    // in the open middle, under the TV: a little kitty, a stack of blocks and a ball
    kittyToy(-0.22, 0.12, 0.02, 0, 0.6, g);
    [[0xfbd3df, 0.12, 0.05], [0xbfe6d6, 0.2, -0.04], [0xfbe7a6, 0.15, 0.02]].forEach(([c, x, z], i) => {
      box(0.07, 0.07, 0.07, paint(c), 0, 0, 0, pickable(group(x, 0.155 + (i === 2 ? 0.07 : 0), z, i * 0.4, g), 'toy block'));
    });
    ball(0.06, paint(0xf48fb1), 0, 0, 0, pickable(group(0.31, 0.18, 0.04, 0, g), 'ball'));
    // the TV: switched on, a little cartoon plays and the room glows with it
    const tv = group(0, 0, 0, 0, g);
    soft(0.36, 0.02, 0.2, 0.008, paint(0x3a3a40), 0, h + 0.01, -0.03, tv);
    cyl(0.022, 0.022, 0.16, chrome, 0, h + 0.09, -0.05, tv);
    soft(1.3, 0.75, 0.045, 0.012, mat(0x1d1d22, null, { roughness: 0.3 }), 0, h + 0.53, -0.05, tv);
    const screen = new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.06, emissive: 0xffffff, emissiveMap: tvShow.texture, emissiveIntensity: 0 });
    flat(1.26, 0.71, screen, 0, h + 0.53, -0.026, tv);
    const glow = new THREE.PointLight(0xd8e4ff, 0, 4.5, 2);
    glow.position.set(2.45, h + 0.6, ZL - 0.23 - 0.7);
    root.add(glow);
    switchable(tv, 'TV', k => { screen.emissiveIntensity = k * 0.8; glow.intensity = k * 0.5; tvShow.on = k > 0.5; }, { ...LIGHT, speed: 5, reach: 1.2 });   // she can switch it on from a step back, clear of the toys
    // and more toys on the floor in front, as drawn
    const toy = (c, x, z, ry) => box(0.08, 0.08, 0.08, paint(c), 0, 0, 0, pickable(group(x, 0.04, z, ry), 'toy block'));
    toy(0xbfe6d6, 2.15, ZL - 0.62, 0.3); toy(0xfbd3df, 2.27, ZL - 0.58, -0.4); toy(0xfbe7a6, 2.2, ZL - 0.7, 0.9);
    kittyToy(2.95, 0, ZL - 0.6, Math.PI - 0.5, 0.8);
  }
  // a kitty print above the sofa, and a spotty-pot plant in the north-east corner
  picture(melodyPosterTex, 0.6, 0.8, 0.04, paint(P.pink), group(2.7, 1.65, 0.006));
  pickable(potPlant(0.38, 0, ZL - 0.38, 0.17, 0.32, mat(0xffffff, dotsTex('#ffffff', '#f4a6ba', 4, 2)), 15, 0.6, 0.22), 'plant');

  // ---------- kitchen along the south wall (21): cooktop and hood at the east end, then the sink ----------
  {
    const x0 = 4.3, x1 = 7.1, L = x1 - x0, dep = 0.6, top = 0.9;
    const g = group((x0 + x1) / 2, 0, dep / 2 + 0.01);
    box(L, 0.08, dep - 0.06, paint(0xe9e2da), 0, 0.04, -0.03, g);
    soft(L, top - 0.12, dep - 0.02, 0.02, paint(P.pink), 0, 0.08 + (top - 0.12) / 2, -0.01, g);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const dx = (i + 0.5) * L / n - L / 2;
      soft(L / n - 0.03, top - 0.18, 0.02, 0.01, paint(P.white), dx, 0.08 + (top - 0.12) / 2, dep / 2 - 0.005, g);
      ball(0.017, gold, dx + (i % 2 ? -1 : 1) * (L / n / 2 - 0.07), top - 0.2, dep / 2 + 0.02, g);
      add(new THREE.ShapeGeometry(heartShape(0.1), 16), paint(0xf7a8c4), dx, 0.45, dep / 2 + 0.008, g);
    }
    soft(L + 0.02, 0.04, dep + 0.02, 0.012, mat(0xfefcf9, null, { roughness: 0.25 }), 0, top - 0.02, 0, g);
    const cx = -L / 2 + 0.45;
    box(0.6, 0.008, 0.48, mat(0x111114, null, { roughness: 0.08 }), cx, top + 0.004, 0, g);
    for (const dx of [-0.14, 0.14]) {
      const ring = add(new THREE.RingGeometry(0.065, 0.08, 40), mat(0x55555c, null, { roughness: 0.4 }), cx + dx, top + 0.009, 0.03, g);
      ring.rotation.x = -Math.PI / 2;
    }
    const kettle = pickable(group(cx + 0.14, top + 0.01, 0.03, 0, g), 'kettle');
    add(turn([[0, 0], [0.075, 0], [0.085, 0.06], [0.07, 0.13], [0.03, 0.155], [0, 0.16]]), paint(P.pink), 0, 0, 0, kettle);
    ball(0.016, paint(P.white), 0, 0.165, 0, kettle);
    add(new THREE.TorusGeometry(0.05, 0.009, 8, 24, Math.PI), paint(P.white), 0, 0.15, 0, kettle).rotation.y = Math.PI / 2;
    cyl(0.008, 0.016, 0.09, paint(P.pink), 0, 0.09, 0.09, kettle).rotation.x = 0.9;
    // a little saucepan on the other ring, and a plate of cupcakes on the counter
    const pan = pickable(group(cx - 0.14, top + 0.01, 0.03, 0.4, g), 'saucepan');
    add(turn([[0, 0], [0.09, 0], [0.095, 0.08], [0.088, 0.082], [0.083, 0.008], [0, 0.008]]), mat(0xc9ced4, null, { metalness: 0.8, roughness: 0.3 }), 0, 0, 0, pan);
    box(0.17, 0.016, 0.03, paint(P.pink), 0.17, 0.07, 0, pan);
    const cakes = pickable(group(-0.15, top, 0.05, 0, g), 'cupcakes');
    add(turn([[0, 0], [0.13, 0], [0.15, 0.012], [0.145, 0.016], [0, 0.008]]), porcelain, 0, 0, 0, cakes);
    for (const [dx, dz, c] of [[-0.055, -0.03, 0xf7a8c4], [0.06, -0.025, 0xc6e2f5], [0, 0.06, 0xfbe7a6]]) {
      add(turn([[0, 0], [0.03, 0], [0.038, 0.045], [0, 0.045]], 16), paint(c), dx, 0.012, dz, cakes);
      ball(0.038, paint(0xfffafa), dx, 0.065, dz, cakes, 1, 0.75, 1);
      ball(0.011, mat(0xe0324d, null, { roughness: 0.35 }), dx, 0.098, dz, cakes);
    }
    // the hood over the cooktop, drawn above it in the sketch: a canopy and a chimney to the ceiling
    const hoodMat = paint(0xfbd3df), back = -dep / 2 - 0.01;
    add(new THREE.CylinderGeometry(0.2, 0.45, 0.3, 4, 1).rotateY(Math.PI / 4), hoodMat, cx, 1.75, back + 0.33, g);
    soft(0.3, H - 1.9, 0.3, 0.01, hoodMat, cx, 1.9 + (H - 1.9) / 2, back + 0.15, g);
    box(0.62, 0.03, 0.62, gold, cx, 1.6, back + 0.33, g);
    // the sink, a gold swan-neck tap
    const sx = 0.6;
    soft(0.5, 0.012, 0.38, 0.05, mat(0xb9c2ca, null, { metalness: 0.8, roughness: 0.3 }), sx, top + 0.002, 0.02, g);
    soft(0.42, 0.006, 0.3, 0.04, mat(0x6e7780, null, { metalness: 0.8, roughness: 0.35 }), sx, top + 0.008, 0.02, g);
    cyl(0.015, 0.018, 0.25, gold, sx, top + 0.125, -0.22, g);
    add(new THREE.TorusGeometry(0.07, 0.012, 10, 24, Math.PI), gold, sx, top + 0.25, -0.15, g).rotation.y = Math.PI / 2;
    // an open shelf to the west of the hood: jars and plates
    const shelfY = 1.55;
    soft(1.4, 0.03, 0.22, 0.01, paint(P.white), 0.55, shelfY, back + 0.12, g);
    [[P.pink, 0.0], [0xffffff, 0.14], [P.butter, 0.28]].forEach(([c, x]) => {
      const jar = pickable(group(x, shelfY, back + 0.12, 0, g), 'jar');
      cyl(0.045, 0.045, 0.12, mat(0xfafcff, null, { roughness: 0.1 }), 0, 0.075, 0, jar);
      cyl(0.048, 0.048, 0.025, paint(c), 0, 0.15, 0, jar);
    });
    for (let i = 0; i < 4; i++) cyl(0.1, 0.08, 0.014, porcelain, 0.95, shelfY + 0.022 + i * 0.016, back + 0.12, g);
    kittyToy(1.12, shelfY + 0.015, back + 0.12, 0, 0.45, g);
  }

  // ---------- the fridge, at the west end of the kitchen: round-edged and pink, lit inside ----------
  {
    const W = 0.72, D = 0.66, Hf = 1.72, t = 0.04, shell = paint(0xf7b6c8), white = paint(P.white);
    const fg = group(7.55, 0, 0.01 + D / 2), cy = 0.06 + (Hf - 0.06) / 2;
    box(W - 0.06, 0.06, D - 0.08, paint(0xe9e2da), 0, 0.03, -0.02, fg);                    // plinth
    soft(W, Hf - 0.06, t, 0.012, shell, 0, cy, -D / 2 + t / 2, fg);                         // back
    for (const s of [-1, 1]) soft(t, Hf - 0.06, D, 0.012, shell, s * (W / 2 - t / 2), cy, 0, fg);
    soft(W, t, D, 0.012, shell, 0, 0.06 + t / 2, 0, fg);
    soft(W, t, D, 0.012, shell, 0, Hf - t / 2, 0, fg);
    // the inside: white walls that light up when the door opens (seen from within, so drawn back-faced)
    const inside = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2e2, emissiveIntensity: 0, roughness: 0.6, side: THREE.BackSide });
    const lining = add(new THREE.BoxGeometry(W - 2 * t, Hf - 0.06 - 2 * t, D - t), inside, 0, (0.06 + t + Hf - t) / 2, t / 2, fg);
    lining.castShadow = lining.receiveShadow = false;
    hideFromAO.push(lining);                     // its faces point the wrong way for the shading pass
    for (const y of [0.58, 1.0, 1.36]) box(W - 2 * t - 0.01, 0.012, D - t - 0.08, mat(0xf4f8fb, null, { roughness: 0.1 }), 0, y, -0.02, fg);
    // the door, hinged on the west side, a gold bar handle and a heart; a bottle in its rack
    const hinge = group(W / 2, 0, D / 2, 0, fg);
    soft(W, Hf - 0.06, 0.05, 0.02, shell, -W / 2, cy, 0.025, hinge);
    soft(W - 0.1, Hf - 0.24, 0.012, 0.004, white, -W / 2, cy, -0.003, hinge);
    soft(W - 0.14, 0.08, 0.07, 0.01, white, -W / 2, 0.92, -0.045, hinge);
    cyl(0.03, 0.03, 0.2, mat(0xbfe6d6, null, { roughness: 0.15 }), -W / 2 - 0.12, 1.0, -0.045, hinge);
    cyl(0.012, 0.012, 0.5, gold, -W + 0.07, Hf * 0.6, 0.085, hinge);
    for (const dy of [-0.22, 0.22]) cyl(0.008, 0.008, 0.04, gold, -W + 0.07, Hf * 0.6 + dy, 0.065, hinge).rotation.x = Math.PI / 2;
    add(new THREE.ShapeGeometry(heartShape(0.16), 24), paint(0xffffff), -W / 2, Hf - 0.32, 0.0505, hinge);
    const fridge = switchable(fg, 'fridge', k => { hinge.rotation.y = k * 1.9; inside.emissiveIntensity = k * 0.3; }, { speed: 1.6, near: [hinge] });
    // food to take out
    const food = (name, x, y, z, build) => { const f = pickable(group(x, y, z, 0, fg), name, { inside: fridge, reach: 0.6 }); build(f); };
    food('milk', -0.16, 1.006, -0.06, f => {
      box(0.08, 0.18, 0.08, white, 0, 0.09, 0, f);
      add(new THREE.CylinderGeometry(0, 0.06, 0.05, 4, 1).rotateY(Math.PI / 4), paint(0xf7a8c4), 0, 0.205, 0, f);
    });
    food('cake', 0.08, 0.586, -0.04, f => {
      cyl(0.1, 0.1, 0.07, paint(0xf7a8c4), 0, 0.035, 0, f);
      cyl(0.1, 0.1, 0.02, paint(0xfffafa), 0, 0.08, 0, f);
      for (let i = 0; i < 5; i++) ball(0.016, mat(0xe0324d, null, { roughness: 0.35 }), Math.cos(i * 1.257) * 0.06, 0.1, Math.sin(i * 1.257) * 0.06, f);
    });
    food('juice', 0.15, 1.366, -0.06, f => {
      cyl(0.035, 0.035, 0.17, mat(0xfbd27a, null, { roughness: 0.2 }), 0, 0.085, 0, f);
      cyl(0.02, 0.02, 0.03, white, 0, 0.185, 0, f);
    });
    food('yogurt', -0.14, 0.1, 0.02, f => {
      cyl(0.04, 0.032, 0.08, white, 0, 0.04, 0, f);
      cyl(0.041, 0.041, 0.006, paint(0xd9c8f0), 0, 0.083, 0, f);
    });
  }

  // ---------- dining (20): a table for four, chairs 16 to 19 ----------
  {
    const cx = 7.4, cz = 2.8, tw = 0.9, td = 1.4, ty = 0.75;
    slab(tw, 0.045, td, 0.12, [paint(P.white), paint(P.white)], cx, ty - 0.045, cz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.03, 0.018, ty - 0.05, paint(P.white), cx + sx * (tw / 2 - 0.1), (ty - 0.05) / 2, cz + sz * (td / 2 - 0.12));
    for (const [sx, sz, color] of [[-1, -1, P.pink], [-1, 1, 0xffffff], [1, -1, 0xffffff], [1, 1, P.pink]]) {
      const px = cx + sx * 0.24, pz = cz + sz * 0.33;
      box(0.26, 0.004, 0.34, paint(color === P.pink ? 0xffffff : P.pink), px, ty + 0.002, pz);
      add(turn([[0, 0], [0.07, 0], [0.11, 0.012], [0.115, 0.016], [0.1, 0.014], [0, 0.006]]), porcelain, 0, 0, 0, pickable(group(px, ty + 0.004, pz), 'plate'));
      pickable(chair(cx + sx * 0.66, pz, sx < 0 ? Math.PI / 2 : -Math.PI / 2, color), 'chair');
    }
    const v = pickable(group(cx, ty, cz), 'roses');
    add(turn([[0, 0], [0.035, 0], [0.045, 0.05], [0.025, 0.11], [0.03, 0.13]]), mat(0xfbd3df, null, { roughness: 0.15 }), 0, 0, 0, v);
    // Five red roses, built like real ones. Each petal is a curved surface: narrow at
    // the base, widest near its rounded top, cupped across, its tip rolling back as the
    // flower opens. They spiral round the head (137.5° apart), the inner ones wrapped
    // tight round the bud, the outer ones opening out; deep red, darker in the heart and
    // at the base, with a velvet sheen. Under each head, green sepals curl down; the stems
    // carry thorns and leaves of three serrated, folded leaflets. Two meshes per rose.
    const surf = (nu, nv, f, color) => {
      const pos = [], col = [], idx = [];
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu * 2 - 1, vv = j / nv, q = f(u, vv);
        pos.push(q[0], q[1], q[2]);
        if (color) { const c = color(u, vv); col.push(c.r, c.g, c.b); }
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    // a petal (or sepal): grows up +y from its base, hollow side towards +z
    const petal = ({ len, wid, cup, curl, wave = 0, ph = 0 }, color) => surf(10, 12, (u, v) => {
      const vt = v * (1 - 0.13 * u * u);
      const w = wid * (0.2 + 0.8 * Math.sin(Math.min(1, vt * 1.25) * Math.PI / 2)) * (1 - 0.3 * smooth(0.82, 1, vt));
      let y = 0, z = 0, th = 0;
      for (let k = 0, n = 12; k < n; k++) { const sv = (k + 0.5) / n * vt; th = curl * smooth(0.5, 1, sv) ** 1.5; y += Math.cos(th) * len * vt / n; z -= Math.sin(th) * len * vt / n; }
      const off = cup * u * u * w * 0.5 + wave * wid * 0.06 * Math.sin(u * 7 + ph) * vt * vt;
      return [u * w / 2, y + Math.sin(th) * off, z + Math.cos(th) * off];
    }, color);
    const noUV = g => { g.deleteAttribute('uv'); return g; };
    function roseHead(base) {
      const parts = [], N = 26;
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1), phi = i * 2.39996, shade = 0.7 + 0.3 * t;
        const g = petal({ len: 0.016 + 0.026 * t ** 0.8, wid: 0.017 + 0.036 * t ** 0.8, cup: 1.15 - 0.8 * t, curl: 1.6 * t * t, wave: t, ph: i }, (u, v) => {
          const edge = Math.abs(u) > 0.8 && v > 0.75 ? 0.82 : 1;
          return base.clone().multiplyScalar(shade * (0.55 + 0.45 * v ** 0.6) * edge);
        });
        g.rotateX(-(0.06 + 1.3 * t ** 1.5));
        g.rotateY(Math.atan2(-Math.cos(phi), -Math.sin(phi)));
        const r0 = 0.0012 + 0.007 * t;
        g.translate(Math.cos(phi) * r0, 0.007 * (1 - t), Math.sin(phi) * r0);
        parts.push(g);
      }
      return mergeGeometries(parts);
    }
    function roseGreen() {                                        // the sepals and the hip, under the head
      const parts = [noUV(new THREE.SphereGeometry(0.006, 10, 8).scale(1, 1.2, 1).translate(0, -0.004, 0))];
      for (let k = 0; k < 5; k++) {
        const g = petal({ len: 0.02, wid: 0.007, cup: 0.5, curl: 0.9 });
        g.rotateX(-1.75).rotateY(k * Math.PI * 2 / 5).translate(0, -0.002, 0);
        parts.push(g);
      }
      return parts;
    }
    const leaflet = (L, W) => surf(6, 10, (u, v) => {
      const hw = W * Math.sin(Math.PI * Math.min(v * 0.92 + 0.04, 1)) ** 0.75 * (1 + 0.1 * (Math.floor(v * 16) % 2));   // a serrated edge
      return [u * hw, v * L, 0.4 * Math.abs(u) * hw - 0.003 * v * v];
    });
    function leaf() {                                            // three leaflets on a stalk
      const parts = [noUV(new THREE.CylinderGeometry(0.0008, 0.001, 0.03, 4).translate(0, 0.015, 0))];
      parts.push(leaflet(0.026, 0.009).translate(0, 0.028, 0));
      for (const s of [-1, 1]) parts.push(leaflet(0.02, 0.0075).rotateZ(s * 1.0).translate(0, 0.014, 0));
      return mergeGeometries(parts);
    }
    const petalMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color(0xff5068), sheenRoughness: 0.45, side: THREE.DoubleSide });
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x2f5c2c, roughness: 0.38, side: THREE.DoubleSide });
    const up = new THREE.Vector3(0, 1, 0);
    [[0, 0, 0.35], [0.052, 0.022, 0.31], [-0.05, 0.02, 0.3], [0.012, -0.052, 0.305], [-0.02, 0.058, 0.28]].forEach(([dx, dz, h], i) => {
      const headAt = new THREE.Vector3(dx, h, dz), from = new THREE.Vector3(dx * 0.2, 0.1, dz * 0.2);
      const dir = headAt.clone().sub(from).normalize(), L = headAt.distanceTo(from);
      const turnTo = new THREE.Quaternion().setFromUnitVectors(up, dir);
      const S = 0.62, M = new THREE.Matrix4().compose(headAt, turnTo.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, i * 1.7)), new THREE.Vector3(S, S, S));
      const base = new THREE.Color(0xcc1530).multiplyScalar(0.9 + 0.2 * Math.sin(i * 3));
      const head = new THREE.Mesh(roseHead(base).applyMatrix4(M), petalMat);
      const green = roseGreen().map(g => g.applyMatrix4(M));
      green.push(noUV(new THREE.CylinderGeometry(0.0026, 0.003, L, 6)).applyQuaternion(turnTo).translate(...from.clone().lerp(headAt, 0.5).toArray()));
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(turnTo);
      for (const [f, a] of [[0.3, 0], [0.5, 2.3], [0.72, 4.4], [0.85, 1.2]]) {               // thorns, hooked a little down
        const out = side.clone().applyAxisAngle(dir, a + i), at = from.clone().lerp(headAt, f).addScaledVector(out, 0.0026);
        const cone = noUV(new THREE.ConeGeometry(0.0018, 0.006, 5).translate(0, 0.003, 0));
        cone.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, out.clone().addScaledVector(dir, -0.45).normalize())).translate(at.x, at.y, at.z);
        green.push(cone);
      }
      for (const [f, a] of [[0.42, 0.5], [0.62, 3.6]]) {                                    // two leaves, reaching out and up
        const out = side.clone().applyAxisAngle(dir, a + i * 0.7), at = from.clone().lerp(headAt, f);
        const Y = out.clone().multiplyScalar(0.8).addScaledVector(dir, 0.6).normalize();
        const Z = up.clone().addScaledVector(Y, -up.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
        green.push(leaf().applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(at)));
      }
      const stems = new THREE.Mesh(mergeGeometries(green), greenMat);
      for (const m of [head, stems]) { m.castShadow = m.receiveShadow = true; v.add(m); }
    });
  }


  // ---------- the backyard, through a door in the kitchen's south wall ----------
  // A lawn behind a white picket fence: stepping stones from the door, a swing, a little
  // apple tree, a flower bed along the far fence, a ball and a watering can. Beyond the
  // fence the view outside shows, as it does through the windows.
  // Outdoors the whole sky lights things, not just the sun: the yard's own materials glow
  // softly with their colour as the sky brightens (setSun turns this up), and are matte.
  const yard = {}, yardMats = [], outdoorOnly = [];
  const yardMat = (color, map = null) => { const m = new THREE.MeshStandardMaterial({ color, map, roughness: 0.9, emissive: map ? 0xffffff : color, emissiveMap: map, emissiveIntensity: 0 }); yardMats.push(m); return m; };
  {
    const { x0, x1, z0, z1 } = YARD, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const grassTex = tex(512, 512, (g, s) => {
      g.fillStyle = '#8fd277'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 9000; i++) {
        const x = rand() * s, y = rand() * s;
        g.strokeStyle = rand() < 0.5 ? 'rgba(62,128,66,0.35)' : 'rgba(214,246,180,0.35)';
        g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rand() - 0.5) * 4, y - 4 - rand() * 6); g.stroke();
      }
      for (let i = 0; i < 30; i++) {                      // daisies
        const x = rand() * s, y = rand() * s;
        g.fillStyle = rand() < 0.6 ? '#ffffff' : '#ffd6e4'; g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffd34d'; g.beginPath(); g.arc(x, y, 1.3, 0, Math.PI * 2); g.fill();
      }
    }, w / 1.6, d / 1.6);
    const lawn = add(new THREE.PlaneGeometry(w, d), yardMat(0xffffff, grassTex), cx, 0.002, cz);
    lawn.rotation.x = -Math.PI / 2;
    lawn.castShadow = false;
    add(new THREE.BoxGeometry(w, 0.3, d), mat(0x2a2326), cx, -0.152, cz).castShadow = false;   // the plot's earth, like the house's base

    // stepping stones from the door
    const stone = yardMat(0xe8e1d6);
    [[8.67, -0.42, 0.2], [8.5, -0.95, 0.8], [8.18, -1.42, 0.3], [7.75, -1.8, 1.1]].forEach(([x, z, r]) => {
      const s = cyl(0.2, 0.21, 0.03, stone, x, 0.015, z); s.scale.z = 0.75; s.rotation.y = r;
    });

    // the white picket fence round three sides
    const white = yardMat(0xf4eee8); yard.fence = white;
    const pickets = [], picket = new THREE.BoxGeometry(0.07, 0.72, 0.022), tip = new THREE.ConeGeometry(0.05, 0.08, 4).rotateY(Math.PI / 4);
    const tips = [], q0 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const run = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.14), rotY = Math.atan2(-(bz - az), bx - ax);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
      for (let i = 0; i <= n; i++) {
        const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n;
        pickets.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.36, z), q, one));
        tips.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.76, z), q0, one));
      }
      for (const y of [0.2, 0.55]) { const r = box(L, 0.05, 0.025, white, (ax + bx) / 2, y, (az + bz) / 2); r.rotation.y = rotY; r.translateZ(0.025); }
    };
    const m0 = MEADOW.z0, md = z0 - m0, mcz = (z0 + m0) / 2;
    run(x0 + 0.04, z0 + 0.04, GATE[0] - 0.05, z0 + 0.04);                // the back fence, with the gate's gap
    run(GATE[1] + 0.05, z0 + 0.04, x1 - 0.04, z0 + 0.04);
    run(x0 + 0.04, m0 + 0.04, x0 + 0.04, z1 - 0.02);                     // the sides, past the yard and the meadow;
    run(x1 - 0.04, NAT.z1, x1 - 0.04, z1 - 0.02);                        // to the west, Natalie's house takes over from the fence
    run(x0 + 0.04, m0 + 0.04, x1 - 0.04, m0 + 0.04);                     // the meadow's far fence
    scatter(picket, white, pickets, root);
    scatter(tip, white, tips, root);

    // the view outside, behind the fence (seen only from inside the yard)
    // (the part above the walls only while the camera is out in the yard, or it would
    // show over the rooms in the views from above)
    const sky = (wd, x, z, rotY) => {
      for (const [y0, y1] of [[0, H], [H, 20]]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(wd, y1 - y0), portalMat);
        p.position.set(x, (y0 + y1) / 2, z); p.rotation.y = rotY; p.renderOrder = -2;
        root.add(p); hideFromAO.push(p);
        if (y0) outdoorOnly.push(p);
      }
    };
    sky(w + 0.2, cx, m0 - 0.02, 0);                                      // a little wider, so no seam shows at the corners
    sky(d + md + 0.2, x0 - 0.02, (z1 + m0) / 2, Math.PI / 2);
    sky(d + md + 0.2, x1 + 0.02, (z1 + m0) / 2, -Math.PI / 2);

    // the flower bed along the far fence
    const bx0 = 2.6, bx1 = 9.15, bz0 = z0 + 0.12, bz1 = z0 + 0.5;
    const edge = yardMat(0xf2e6d8);
    box(bx1 - bx0, 0.16, 0.04, edge, (bx0 + bx1) / 2, 0.08, bz1);
    for (const x of [bx0, bx1]) box(0.04, 0.16, bz1 - bz0, edge, x, 0.08, (bz0 + bz1) / 2);
    box(bx1 - bx0 - 0.04, 0.12, bz1 - bz0 - 0.02, yardMat(0x6b4f3c), (bx0 + bx1) / 2, 0.06, (bz0 + bz1) / 2);
    const stems = [], heads = { 0xf47aa0: [], 0xffffff: [], 0xffd34d: [], 0xc9a8f0: [], 0xf9a8c8: [] }, colours = Object.keys(heads);
    for (let x = bx0 + 0.1; x < bx1 - 0.06; x += 0.11) for (const f of [0.3, 0.72]) {
      const z = bz0 + (bz1 - bz0) * f + (rand() - 0.5) * 0.06, h = 0.3 + rand() * 0.22, xx = x + (rand() - 0.5) * 0.05;
      stems.push(new THREE.Matrix4().compose(new THREE.Vector3(xx, 0.12 + h / 2, z), q0, new THREE.Vector3(1, h, 1)));
      heads[colours[(rand() * colours.length) | 0]].push(new THREE.Matrix4().compose(new THREE.Vector3(xx, 0.12 + h, z), q0, new THREE.Vector3(1, 0.7, 1)));
    }
    scatter(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), yardMat(0x6fae7c), stems, root);
    for (const c of colours) scatter(new THREE.SphereGeometry(0.035, 10, 8), yardMat(+c), heads[c], root);
    yard.bed = [bx0, bx1, bz0, bz1];
    yard.bounds = { x0: YARD.x0, x1: YARD.x1, z0: MEADOW.z0, z1: YARD.z1 };   // the yard and the meadow
    // along the front of the bed, bigger flowers she can pick (Space) and carry about
    {
      const petals = new THREE.Shape();
      for (let i = 0; i <= 80; i++) {
        const a = i / 80 * Math.PI * 2, r = 0.032 + 0.026 * Math.abs(Math.cos(a * 2.5));
        i ? petals.lineTo(Math.cos(a) * r, Math.sin(a) * r) : petals.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      const petalGeo = new THREE.ExtrudeGeometry(petals, { depth: 0.006, bevelEnabled: false }), stemGeo = new THREE.CylinderGeometry(0.006, 0.007, 1, 6);
      const leafGeo = new THREE.SphereGeometry(0.03, 8, 6).scale(1, 0.25, 0.5), middle = new THREE.SphereGeometry(0.018, 10, 8).scale(1, 1, 0.6);
      const stemM = yardMat(0x6fae7c), centre = yardMat(0xffc94d);
      const kinds = [0xf47aa0, 0xffffff, 0xffd34d, 0xc9a8f0, 0xf9a8c8, 0xff9e7a].map(c => yardMat(c));
      let n = 0;
      for (let x = bx0 + 0.2; x < bx1 - 0.1; x += 0.3, n++) {
        const h = 0.36 + rand() * 0.12, fg = pickable(group(x + (rand() - 0.5) * 0.06, 0.12, bz1 - 0.08, (rand() - 0.5) * 0.6), 'flower', { lay: [0, 0, 0] });   // held up in front of her, not over her head
        const stem = new THREE.Mesh(stemGeo, stemM); stem.scale.y = h; stem.position.y = h / 2; fg.add(stem);
        const leaf = new THREE.Mesh(leafGeo, stemM); leaf.position.set(0.025, h * 0.4, 0); leaf.rotation.z = 0.5; fg.add(leaf);
        const head = group(0, h, 0, 0, fg); head.rotation.x = -0.5;
        head.add(new THREE.Mesh(petalGeo, kinds[n % kinds.length]));
        const mid = new THREE.Mesh(middle, centre); mid.position.z = 0.008; head.add(mid);
      }
    }

    // a little apple tree in the corner
    const tg = group(x0 + 1.2, 0, z0 + 1.3);
    cyl(0.08, 0.12, 1.5, yardMat(0x9b7357), 0, 0.75, 0, tg);
    const crown = group(0, 1.55, 0, 0, tg), leaves = yardMat(0x86c46f), apple = yardMat(0xe0404f);
    [[0, 0.35, 0, 0.6], [0.38, 0.1, 0.1, 0.42], [-0.35, 0.15, -0.1, 0.45], [0.05, 0.05, 0.38, 0.42], [0, 0.12, -0.38, 0.4], [0.1, 0.72, 0.05, 0.4]].forEach(([x, y, z, r]) => ball(r, leaves, x, y, z, crown));
    for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 0.05 + (i % 3) * 0.28; ball(0.05, apple, Math.cos(a) * 0.55, y, Math.sin(a) * 0.55, crown); }
    live.add(crown);
    yard.tree = { obj: tg, crown, x: x0 + 1.2, z: z0 + 1.3 };

    // the swing: an A-frame, the seat hanging from a pivot so it can swing
    const sx = 6.5, sz = -1.75, top = 1.85, len = 1.4, frame = yardMat(0xf2a9be);
    for (const ex of [sx - 0.72, sx + 0.72]) for (const s of [-1, 1]) {
      const leg = cyl(0.035, 0.04, Math.hypot(top, 0.5), frame, ex, top / 2, sz + s * 0.25);
      leg.rotation.x = -s * Math.atan2(0.5, top);
    }
    cyl(0.04, 0.04, 1.56, frame, sx, top, sz).rotation.z = Math.PI / 2;
    const pivot = group(sx, top, sz);
    for (const dx of [-0.2, 0.2]) cyl(0.008, 0.008, len, edge, dx, -len / 2, 0, pivot);
    soft(0.5, 0.04, 0.22, 0.015, white, 0, -len, 0, pivot);
    live.add(pivot);
    yard.swing = { pivot, x: sx, z: sz, y: top, len };

    // things to play with
    const ballG = pickable(group(7.7, 0, -0.95), 'ball');
    ball(0.11, mat(0xf48fb1, null, { roughness: 0.4 }), 0, 0.11, 0, ballG);
    ball(0.112, mat(0xffffff, null, { roughness: 0.4 }), 0, 0.11, 0, ballG, 1, 0.25, 1);
    const can = pickable(group(9.0, 0, z0 + 0.75, -0.6), 'watering can');
    cyl(0.08, 0.09, 0.16, paint(0x8fd3c4), 0, 0.08, 0, can);
    cyl(0.01, 0.016, 0.2, paint(0x8fd3c4), 0, 0.15, 0.13, can).rotation.x = 0.9;
    add(new THREE.TorusGeometry(0.06, 0.01, 8, 20, Math.PI), paint(0x8fd3c4), 0, 0.16, -0.02, can).rotation.y = Math.PI / 2;

    // ---- the meadow, through the garden gate beside the flowers ----
    // More lawn to run about on: daisies in the grass (flat, so she walks over them), round
    // bushes along the fences, a little pond with lily pads in a ring of stones, and a
    // picnic blanket with a basket.
    const mg = grassTex.clone(); mg.needsUpdate = true; mg.repeat.set(w / 1.6, md / 1.6);
    const meadow = add(new THREE.PlaneGeometry(w, md), yardMat(0xffffff, mg), cx, 0.002, mcz);
    meadow.rotation.x = -Math.PI / 2;
    meadow.castShadow = false;
    add(new THREE.BoxGeometry(w, 0.3, md), mat(0x2a2326), cx, -0.152, mcz).castShadow = false;
    // the gate: white pickets on a frame, hung on its west post; it starts shut and swings out into the meadow
    for (const x of [GATE[0] - 0.05, GATE[1] + 0.05]) { box(0.09, 0.95, 0.09, white, x, 0.475, z0 + 0.04); ball(0.05, white, x, 0.98, z0 + 0.04); }
    {
      const gw = GATE[1] - GATE[0] - 0.04, gg = group(GATE[1] - 0.02, 0.06, z0 + 0.04, Math.PI);
      for (const y of [0.15, 0.55]) box(gw, 0.06, 0.03, white, gw / 2, y, 0, gg);
      box(gw * 1.05, 0.05, 0.025, white, gw / 2, 0.35, 0, gg).rotation.z = Math.atan2(0.4, gw);   // the brace
      for (let i = 0; i < 6; i++) { const px = 0.05 + i * (gw - 0.1) / 5; box(0.065, 0.66, 0.022, white, px, 0.33, 0.02, gg); add(new THREE.ConeGeometry(0.05, 0.08, 4).rotateY(Math.PI / 4), white, px, 0.7, 0.02, gg); }
      ball(0.025, gold, gw - 0.06, 0.45, 0.04, gg);
      switchable(gg, 'gate', k => { gg.rotation.y = Math.PI + (Math.PI / 2 + 0.08 - Math.PI) * k; }, { on: false, speed: 1.4 });
    }
    // stepping stones from the gate
    [[1.9, z0 - 0.45, 0.4], [2.2, z0 - 1.0, 1.0], [2.0, z0 - 1.55, 0.2]].forEach(([x, z, r]) => { const s = cyl(0.2, 0.21, 0.03, stone, x, 0.015, z); s.scale.z = 0.75; s.rotation.y = r; });
    // daisies and clover flowers, flat in the grass
    {
      const daisy = [], pinkD = [], hearts = [], one3 = new THREE.Vector3(1, 1, 1);
      for (let i = 0; i < 260; i++) {
        const x = x0 + 0.3 + rand() * (w - 0.6), z = m0 + 0.3 + rand() * (md - 0.6);
        if (Math.hypot((x - 6.6) / 1.4, (z - (m0 + 2.3)) / 1.05) < 1) continue;          // not in the pond
        const s = 0.7 + rand() * 0.6, m4 = new THREE.Matrix4().compose(new THREE.Vector3(x, 0.012, z), q0, new THREE.Vector3(s, 1, s));
        (rand() < 0.65 ? daisy : pinkD).push(m4);
        hearts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.016, z), q0, new THREE.Vector3(s, 1, s)));
      }
      const petalsGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.006, 10), heartGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.008, 8);
      scatter(petalsGeo, yardMat(0xffffff), daisy, root);
      scatter(petalsGeo, yardMat(0xffc4dc), pinkD, root);
      scatter(heartGeo, yardMat(0xffd34d), hearts, root);
    }
    // round bushes along the fences
    const bushM = yardMat(0x6db86a), berry = yardMat(0xff7aa8);
    for (const [x, z, r] of [[0.55, m0 + 0.6, 0.45], [0.5, m0 + 3.6, 0.38], [8.3, m0 + 0.6, 0.45], [4.4, m0 + 0.5, 0.42]]) {
      ball(r, bushM, x, r * 0.8, z, root, 1, 0.85, 1);
      ball(r * 0.7, bushM, x + r * 0.5, r * 0.6, z + r * 0.3, root, 1, 0.85, 1);
      for (let k = 0; k < 6; k++) ball(0.035, berry, x + Math.cos(k * 1.7) * r * 0.8, r * (0.6 + 0.25 * Math.sin(k)), z + Math.sin(k * 1.7) * r * 0.8, root);
    }
    // the pond
    {
      const px = 6.6, pz = m0 + 2.3, rx = 1.3, rz = 0.95;
      const water = add(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x5fb8e8, roughness: 0.08, metalness: 0.2, emissive: 0x2f78a8, emissiveIntensity: 0.25 }), px, 0.012, pz);
      water.rotation.x = -Math.PI / 2; water.scale.set(rx, rz, 1); water.castShadow = false;
      const pondStone = yardMat(0xc9c2b6);
      for (let k = 0; k < 22; k++) { const a = k / 22 * Math.PI * 2; ball(0.13 + rand() * 0.04, pondStone, px + Math.cos(a) * (rx + 0.05), 0.04, pz + Math.sin(a) * (rz + 0.05), root, 1, 0.55, 1); }
      const pad = yardMat(0x58a85a);
      for (const [dx, dz, r] of [[-0.4, 0.2, 0.17], [0.35, -0.25, 0.14], [0.55, 0.3, 0.12]]) {
        const p = add(new THREE.CircleGeometry(r, 20, 0.3, Math.PI * 2 - 0.6), pad, px + dx, 0.018, pz + dz); p.rotation.x = -Math.PI / 2; p.castShadow = false;
      }
      ball(0.05, yardMat(0xffa8c8), px - 0.4, 0.05, pz + 0.2, root, 1, 0.7, 1);                     // a water lily
    }
    // a picnic blanket and basket
    {
      const ging = tex(128, 128, (g, s) => {
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
        g.fillStyle = 'rgba(244,122,160,0.55)';
        for (let i = 0; i < 4; i++) { g.fillRect(i * 32, 0, 16, s); g.fillRect(0, i * 32, s, 16); }
      }, 3, 2);
      const bl = add(new THREE.PlaneGeometry(1.5, 1.1), yardMat(0xffffff, ging), 3.2, 0.006, m0 + 3.0);
      bl.rotation.x = -Math.PI / 2; bl.rotation.z = 0.15; bl.castShadow = false;
      const wicker = yardMat(0xc99a5e);
      box(0.34, 0.2, 0.24, wicker, 2.55, 0.1, m0 + 2.55);
      add(new THREE.TorusGeometry(0.13, 0.012, 6, 20, Math.PI), wicker, 2.55, 0.2, m0 + 2.55);
      ball(0.04, yardMat(0xe0404f), 2.48, 0.22, m0 + 2.5); ball(0.04, yardMat(0xe0404f), 2.6, 0.22, m0 + 2.58);
    }
    yard.picnic = [3.2, m0 + 3.0];
  }
  // the back door, hung on its west side; it starts shut
  doorTrim('x', 0, YARD_DOOR);
  door(doorLeaf(YARD_DOOR[1] - 0.02, 0.03, YARD_DOOR[1] - YARD_DOOR[0] - 0.02, 0), Math.PI, 1.5 * Math.PI - 0.12, false);

  // ---------- Natalie's house: her whole home from room-for-natalie, west of the meadow ----------
  // Its east wall stands where the meadow's west fence was, with a door into her living
  // room just beside the pond. Inside, everything is as it is in Room for Natalie (built
  // there in that home's own coordinates: 8.4 m north-south by 6 m, the TV wall facing
  // east); here it is put in a group turned a quarter, so its east wall faces the meadow
  // and the sunrise still comes in at its east windows. Outside it has a clapboard skin, a
  // name plaque over the door and a lilac roof (shown only while the camera is outdoors).
  const natRoof = group(0, 0, 0), planLamp = lamp;
  {
    const nr = group(12.4, 0, -13.2, Math.PI / 2);          // her x (south) -> plan -z, her z (west) -> plan +x
    nr.updateMatrixWorld(true);
    const toPlan = (x, y, z) => root.worldToLocal(nr.localToWorld(new THREE.Vector3(x, y, z)));
    const natLamps = [];
    cur = nr;
    (() => {
      const W = 8.4, D = 6.0, U = u => -W / 2 + u * W, V = v => -D / 2 + v * D;
      const PX = U(0.632), PZ = V(0.667), Y0 = 0.75, Y1 = 2.15, DEEP = 0.3;
      const MEADOW_DOOR = [-4.0, -3.1];                        // new: the door from the meadow, in the east wall by the kitchen corner
      const P = { pink: 0xf7c6d0, blush: 0xf9dfe3, mint: 0xbfe6d6, lilac: 0xd9c8f0, butter: 0xfbe7a6, sky: 0xc6e2f5, cream: 0xfff6ea, white: 0xfdfaf6 };
      const scene = nr;                                        // her code hangs a few things straight on its scene
      const lamp = (x, y, z, o) => {                           // her lamps, placed in plan coordinates, and switchable
        const at = toPlan(x, y, z), l = planLamp(at.x, at.y, at.z, o);
        const pg = new THREE.Group();                          // the click proxy, in a group of its own, is what she switches
        root.add(pg); pg.add(l.proxy);
        l.switch = switchable(pg, 'lamp', k => setLamp(l, k > 0.5), LIGHT);
        natLamps.push(l);
        return l;
      };
      // Soft blush plaster. One tile = 2.5 m.
      const plasterTex = tex(1024, 1024, (g, w, h) => {
        g.fillStyle = '#f7e3e1'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 1200; i++) {
          const x = rand() * w, y = rand() * h, r = 12 + rand() * 70;
          g.fillStyle = rand() < 0.5 ? 'rgba(255,250,246,0.06)' : 'rgba(214,168,170,0.045)';
          for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill(); }
        }
      }, 1 / 2.5);
      const stuccoTex = plasterTex;            // the window reveals use this name

      // Pale oak planks, 0.18 m wide; the texture holds eight of them (1.44 m square).
      const plankTex = tex(1024, 1024, (g, w, h) => {
        const n = 8, pw = w / n;
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < 3; k++) {                       // each plank is a few boards end to end
            const y0 = (k + (i % 2) * 0.5) * h / 3 % h;
            g.fillStyle = `hsl(${30 + rand() * 6}, ${36 + rand() * 10}%, ${80 + rand() * 6}%)`;
            g.fillRect(i * pw, y0, pw, h / 3);
            if (y0 + h / 3 > h) g.fillRect(i * pw, 0, pw, y0 + h / 3 - h);
            g.fillStyle = 'rgba(120,90,60,0.35)'; g.fillRect(i * pw, y0, pw, 2);
          }
          g.strokeStyle = 'rgba(150,115,80,0.16)';
          for (let k = 0; k < 14; k++) {
            const x = i * pw + 6 + rand() * (pw - 12);
            g.lineWidth = 1 + rand() * 2;
            g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, h / 3, x - 6, 2 * h / 3, x, h); g.stroke();
          }
          g.fillStyle = 'rgba(110,80,55,0.45)'; g.fillRect(i * pw, 0, 2, h);
        }
      }, W / 1.44, D / 1.44);


      // The living-room rug: cream, scalloped pink border, a big flower in the middle and daisies about it.
      const rugTex = tex(1024, 732, (g, w, h) => {
        g.fillStyle = '#fff1e8'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#f2a9bb'; g.lineWidth = 16;
        g.strokeRect(34, 34, w - 68, h - 68);
        g.fillStyle = '#f2a9bb';
        for (let x = 60; x < w - 40; x += 46) for (const y of [34, h - 34]) { g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.fill(); }
        for (let y = 60; y < h - 40; y += 46) for (const x of [34, w - 34]) { g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.fill(); }
        const cx = w / 2, cy = h / 2;
        g.fillStyle = '#9fd3b0';                                 // leaves either side, as drawn
        for (const s of [-1, 1]) { g.save(); g.translate(cx + s * 150, cy + 30); g.rotate(s * -0.5); g.beginPath(); g.ellipse(0, 0, 130, 44, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
        for (let i = 0; i < 10; i++) {                           // the big flower
          const a = i / 10 * Math.PI * 2;
          g.fillStyle = i % 2 ? '#f6b3c4' : '#f9c7d4';
          g.save(); g.translate(cx + Math.cos(a) * 82, cy + Math.sin(a) * 82); g.rotate(a);
          g.beginPath(); g.ellipse(0, 0, 78, 46, 0, 0, Math.PI * 2); g.fill(); g.restore();
        }
        g.fillStyle = '#ffd77a'; g.beginPath(); g.arc(cx, cy, 58, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 26; i++) {                           // daisies
          const x = 90 + rand() * (w - 180), y = 90 + rand() * (h - 180);
          if (Math.hypot(x - cx, y - cy) < 240) continue;
          g.fillStyle = '#ffffff';
          for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 10, 6, a, 0, Math.PI * 2); g.fill(); }
          g.fillStyle = '#ffd77a'; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
        }
      });

      // Little hearts and stars on pink, for the duvet. One tile = 0.5 m.
      const duvetTex = tex(512, 512, (g, s) => {
        g.fillStyle = '#f9cfdb'; g.fillRect(0, 0, s, s);
        const heart = (x, y, k) => {
          g.save(); g.translate(x, y); g.scale(k, k); g.beginPath();
          g.moveTo(0, 8); g.bezierCurveTo(-22, -6, -12, -26, 0, -12); g.bezierCurveTo(12, -26, 22, -6, 0, 8); g.fill(); g.restore();
        };
        const star = (x, y, r) => {
          g.beginPath();
          for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
          g.fill();
        };
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
          const x = (i + 0.25 + (j % 2) * 0.5) * s / 4, y = (j + 0.5) * s / 4;
          g.fillStyle = '#ffffff'; heart(x, y, 1.1);
          g.fillStyle = '#fff3b8'; star(x + s / 8, y + s / 9, 9);
        }
      }, 2, 2);


      // The desk plant's pot: cream with pink waves, as drawn.
      const wavyTex = tex(256, 128, (g, w, h) => {
        g.fillStyle = '#fff3ea'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#f2a0b5'; g.lineWidth = 7;
        for (const y of [32, 64, 96]) { g.beginPath(); for (let x = 0; x <= w; x += 4) g.lineTo(x, y + 9 * Math.sin(x / w * Math.PI * 8)); g.stroke(); }
      });


      // The bedroom print: a rainbow and a cloud over a sleeping kitten and the moon.
      const printTex = tex(512, 666, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#d9e8fb'); bg.addColorStop(1, '#fbe3ec');
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        ['#f6b3c4', '#fbd9a4', '#fff0a8', '#bfe6d6', '#c6dcf5', '#d9c8f0'].forEach((c, i) => {
          g.strokeStyle = c; g.lineWidth = 22; g.beginPath(); g.arc(w / 2, 420, 200 - i * 22, Math.PI, 0); g.stroke();
        });
        g.fillStyle = '#ffffff';
        for (const [x, y, r] of [[150, 410, 52], [210, 380, 64], [280, 400, 56], [340, 420, 44], [230, 430, 60]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(400, 110, 46, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#d9e8fb'; g.beginPath(); g.arc(420, 96, 42, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff8f0';                                  // a kitten curled up asleep on the cloud
        g.beginPath(); g.ellipse(250, 330, 56, 34, 0, 0, Math.PI * 2); g.fill();
        for (const [x0, x1, x2] of [[204, 212, 224], [228, 238, 248]]) { g.beginPath(); g.moveTo(x0, 312); g.lineTo(x1, 286); g.lineTo(x2, 310); g.closePath(); g.fill(); }
        g.strokeStyle = '#3a2a2e'; g.lineWidth = 3; g.beginPath(); g.arc(226, 328, 6, 0, Math.PI); g.stroke();
        g.fillStyle = '#8a7a9a'; g.font = 'italic 34px Georgia, serif'; g.textAlign = 'center'; g.fillText('sweet dreams', w / 2, 590);
      });

      const woodTex = (base, grain, rep = 1) => tex(1024, 1024, (g, w, h) => {
        g.fillStyle = base; g.fillRect(0, 0, w, h);
        g.strokeStyle = grain;
        for (let i = 0; i < 260; i++) {
          const y = rand() * h;
          g.globalAlpha = 0.06 + rand() * 0.22; g.lineWidth = 1 + rand() * 3;
          g.beginPath(); g.moveTo(0, y);
          g.bezierCurveTo(w / 3, y + rand() * 14 - 7, 2 * w / 3, y + rand() * 14 - 7, w, y); g.stroke();
        }
        g.globalAlpha = 1;
      }, rep);

      const plaidTex = (base, band, line, rx, ry = rx) => tex(256, 256, (g, s) => {
        g.fillStyle = base; g.fillRect(0, 0, s, s);
        g.fillStyle = band; g.globalAlpha = 0.55;
        g.fillRect(0, 40, s, 68); g.fillRect(40, 0, 68, s);
        g.globalAlpha = 1; g.strokeStyle = line; g.lineWidth = 6;
        g.beginPath(); g.moveTo(0, 184); g.lineTo(s, 184); g.moveTo(184, 0); g.lineTo(184, s); g.stroke();
      }, rx, ry);

      const linenTex = (base, thread, rx, ry) => tex(256, 256, (g, s) => {
        g.fillStyle = base; g.fillRect(0, 0, s, s);
        g.strokeStyle = thread;
        for (let i = 0; i < s; i += 4) {
          g.globalAlpha = 0.1 + rand() * 0.2; g.lineWidth = 1;
          g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.moveTo(0, i); g.lineTo(s, i); g.stroke();
        }
        g.globalAlpha = 1;
      }, rx, ry);

      const wovenTex = (rx, ry) => tex(256, 256, (g, s) => {
        g.fillStyle = '#e3c88c'; g.fillRect(0, 0, s, s);
        g.strokeStyle = '#a57f3e'; g.lineWidth = 5;
        for (let y = 16; y < s; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
        g.lineWidth = 3;
        for (let x = 16; x < s; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
      }, rx, ry);


      // The toy on the bed, from Natalie's photos: a yellow plush chick about 30 cm tall,
      // its round head wider than its body, stubby wings, a red three-lobed comb, a pouty
      // orange beak, brown eyes, pink swirl cheeks, big orange feet and a pink stitched x.
      function chickToy(x, y, z, rotY) {
        const g = pickable(group(x, y, z, rotY), 'chick'), plush = [];
        const yellow = mat(0xf0e35a, null, { roughness: 1 }), orange = mat(0xf59a3a, null, { roughness: 0.9 });
        const red = mat(0xd9302c, null, { roughness: 0.9 }), brown = mat(0x3a2216, null, { roughness: 0.35 }), stitch = paint(0xe57d9b);
        const part = (r, m, px, py, pz, sx = 1, sy = 1, sz = 1, fur = true) => {
          const p = add(new THREE.SphereGeometry(r, 22, 16), m, px, py, pz, g);
          p.scale.set(sx, sy, sz);
          if (fur) plush.push(p);
          return p;
        };
        for (const s2 of [-1, 1]) {
          part(1, orange, s2 * 0.045, 0.022, 0.03, 0.042, 0.024, 0.058);
          for (const t of [-1, 0, 1]) part(0.016, orange, s2 * 0.045 + t * 0.022, 0.02, 0.083, 1, 0.9, 1);
        }
        part(1, yellow, 0, 0.105, 0, 0.085, 0.085, 0.075);
        for (const s2 of [-1, 1]) { const w = part(1, yellow, s2 * 0.088, 0.125, 0.005, 0.045, 0.02, 0.035); w.rotation.z = -s2 * 0.55; }
        const HX = 0.115, HY = 0.1, HZ = 0.092, hy = 0.255;
        part(1, yellow, 0, hy, 0, HX, HY, HZ);
        wizardHat(0.05, g, 0.03, hy + HY + 0.01, -0.01, -0.2);         // her chick gets a wizard hat too
        for (const i of [-1, 0, 1]) { const c = part(0.024, red, i * 0.026, hy + HY - 0.004 + (i ? 0 : 0.012), -0.008, 0.9, 1.35, 0.8, false); c.rotation.z = -i * 0.45; }
        const onHead = (px, py, lift) => {
          const pz = HZ * Math.sqrt(Math.max(0, 1 - (px / HX) ** 2 - (py / HY) ** 2));
          const n = new THREE.Vector3(px / (HX * HX), py / (HY * HY), pz / (HZ * HZ)).normalize();
          return [new THREE.Vector3(px, hy + py, pz).addScaledVector(n, lift), n];
        };
        const zz = new THREE.Vector3(0, 0, 1);
        for (const s2 of [-1, 1]) {
          const [at, n] = onHead(s2 * 0.042, 0.012, 0.008);
          const eye = part(1, brown, at.x, at.y, at.z, 0.0115, 0.0155, 0.006, false);
          eye.quaternion.setFromUnitVectors(zz, n);
          part(0.0035, paint(0xffffff), at.x + s2 * 0.003, at.y + 0.006, at.z + 0.004, 1, 1, 1, false);
          const [ca, cn] = onHead(s2 * 0.074, -0.03, 0.008);
          for (const r of [0.015, 0.008]) { const ring = add(new THREE.TorusGeometry(r, 0.0022, 6, 28), stitch, ca.x, ca.y, ca.z, g); ring.quaternion.setFromUnitVectors(zz, cn); }
        }
        const [ba] = onHead(0, -0.014, 0.012);
        part(1, orange, ba.x, ba.y, ba.z, 0.031, 0.015, 0.024, false);
        part(1, orange, ba.x, ba.y - 0.017, ba.z - 0.004, 0.025, 0.011, 0.018, false);
        for (const a of [0.8, -0.8]) { const st = box(0.018, 0.003, 0.003, stitch, 0, 0.075, 0.082, g); st.rotation.z = a; }
        fluff(plush, { length: 0.0065, layers: 10, strand: 0.0017, droop: 0.05, shade: 0.75 });
        return g;
      }

      const floor = add(new THREE.PlaneGeometry(W, D), mat(0xffffff, plankTex, { roughness: 0.55, bumpMap: plankTex, bumpScale: 0.4 }), 0, 0, 0);
      floor.rotation.x = -Math.PI / 2;
      floor.castShadow = false;
      box(W + 0.24, 0.3, D + 0.24, mat(0x2a2326), 0, -0.152, 0).castShadow = false;   // the slab the home stands on
      const bathFloor = add(new THREE.PlaneGeometry(W / 2 - PX, D / 2 - PZ), mat(0xffffff, tileTex((W / 2 - PX) / 0.6, (D / 2 - PZ) / 0.6), { roughness: 0.25 }),
        (PX + W / 2) / 2, 0.002, (PZ + D / 2) / 2);
      bathFloor.rotation.x = -Math.PI / 2;
      bathFloor.castShadow = false;

      // Outer walls are single inward-facing sheets: they vanish when seen from
      // behind, yet still block the sun, so light only enters through the windows.
      // openings: [left, right, bottom, top] in the wall's own x; a bottom of 0 is a doorway.
      const wallMat = mat(0xffffff, plasterTex, { roughness: 1, shadowSide: THREE.DoubleSide, bumpMap: plasterTex, bumpScale: 0.5 });
      function wall(width, openings, x, z, rotY) {
        const s = new THREE.Shape(), doors = openings.filter(o => o[2] === 0).sort((a, b) => a[0] - b[0]);
        s.moveTo(-width / 2, 0);
        for (const [a, b, , top] of doors) { s.lineTo(a, 0); s.lineTo(a, top); s.lineTo(b, top); s.lineTo(b, 0); }
        s.lineTo(width / 2, 0); s.lineTo(width / 2, H); s.lineTo(-width / 2, H); s.closePath();
        for (const [a, b, y0, y1] of openings.filter(o => o[2] > 0)) {
          const hole = new THREE.Path();
          hole.moveTo(a, y0); hole.lineTo(a, y1); hole.lineTo(b, y1); hole.lineTo(b, y0); hole.closePath();
          s.holes.push(hole);
        }
        const m = add(new THREE.ShapeGeometry(s), wallMat, x, 0, z);
        m.rotation.y = rotY;
      }
      const LIVING_WINDOW = [U(0.4), U(0.54)];          // TV wall (east), between the two curtains
      const BED_WINDOW = [-0.6, 0.4];                     // bedroom's south wall, z range
      const BED_EAST_WINDOW = [1.85, 2.85];               // a second bedroom window, on the east wall, for the morning sun
      const FRONT_DOOR = [U(0.48), U(0.61)];              // south wall, x range, beside the partition
      wall(W, [[...LIVING_WINDOW, Y0, Y1], [...BED_EAST_WINDOW, Y0, Y1], [...MEADOW_DOOR, 0, DOOR_H]], 0, -D / 2, 0);   // east (local x = world x)
      wall(D, [[...BED_WINDOW, Y0, Y1]], W / 2, 0, -Math.PI / 2);                  // east  (local x = world z)
      wall(W, [[-FRONT_DOOR[1], -FRONT_DOOR[0], 0, DOOR_H]], 0, D / 2, Math.PI);   // south (local x = -world x)
      wall(D, [], -W / 2, 0, Math.PI / 2);                                         // west
      const ceiling = add(new THREE.PlaneGeometry(W, D), mat(0xfffaf4, null, { roughness: 1, shadowSide: THREE.DoubleSide }), 0, H, 0);
      ceiling.rotation.x = Math.PI / 2;

      // The partitions, drawn as thick walls in the sketch: real blocks, with a
      // doorway from the living room into the bedroom and one from the bedroom into the bath.
      const inner = mat(0xffffff, plasterTex, { roughness: 1 }), cut = mat(0x3b3036, null, { roughness: 1 });
      const BED_DOOR = [V(0.32), V(0.47)];               // in the north-south partition, z range
      const BATH_DOOR = [U(0.81) - 0.03, U(0.897) + 0.03]; // in the east-west partition, x range
      // Where a partition is cut off (its top, and any end that meets an outer wall) it shows
      // the dark section colour of the base slab, as in an architect's cut-away model.
      const block = (x0, x1, z0, z1, y0 = 0, y1 = H) => {
        const ends = [x1 >= W / 2, x0 <= -W / 2, y1 >= H, false, z1 >= D / 2, z0 <= -D / 2];   // +x -x +y -y +z -z
        return add(meterUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), x1 - x0, y1 - y0, z1 - z0), ends.map(e => e ? cut : inner), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      };
      block(PX - T / 2, PX + T / 2, -D / 2, BED_DOOR[0]);
      block(PX - T / 2, PX + T / 2, BED_DOOR[0], BED_DOOR[1], DOOR_H);
      block(PX - T / 2, PX + T / 2, BED_DOOR[1], D / 2);
      block(PX + T / 2, BATH_DOOR[0], PZ - T / 2, PZ + T / 2);
      block(BATH_DOOR[0], BATH_DOOR[1], PZ - T / 2, PZ + T / 2, DOOR_H);
      block(BATH_DOOR[1], W / 2, PZ - T / 2, PZ + T / 2);
      // white architraves round both doorways, on both faces
      const trim = paint(P.white);
      for (const s of [-1, 1]) {
        const x = PX + s * (T / 2 + 0.01);
        for (const z of BED_DOOR) box(0.02, DOOR_H + 0.06, 0.07, trim, x, (DOOR_H + 0.06) / 2, z + (z === BED_DOOR[0] ? -0.035 : 0.035));
        box(0.02, 0.07, BED_DOOR[1] - BED_DOOR[0] + 0.14, trim, x, DOOR_H + 0.035, (BED_DOOR[0] + BED_DOOR[1]) / 2);
        const z = PZ + s * (T / 2 + 0.01);
        for (const x2 of BATH_DOOR) box(0.07, DOOR_H + 0.06, 0.02, trim, x2 + (x2 === BATH_DOOR[0] ? -0.035 : 0.035), (DOOR_H + 0.06) / 2, z);
        box(BATH_DOOR[1] - BATH_DOOR[0] + 0.14, 0.07, 0.02, trim, (BATH_DOOR[0] + BATH_DOOR[1]) / 2, DOOR_H + 0.035, z);
      }


      magicExtras.walls.push(wallMat); magicExtras.inners.push(inner); magicExtras.floors.push(floor.material); magicExtras.ceils.push(ceiling.material);
      // her windows: the living room's and the bedroom's on the east wall, shut, curtains tied back; the bedroom's south one open
      windowUnit(LIVING_WINDOW[1] - LIVING_WINDOW[0], DEEP, (LIVING_WINDOW[0] + LIVING_WINDOW[1]) / 2, -D / 2, 0, sheerMap, 0.06, false, [1.3, 1.3], true, Y0, Y1);
      windowUnit(BED_EAST_WINDOW[1] - BED_EAST_WINDOW[0], DEEP, (BED_EAST_WINDOW[0] + BED_EAST_WINDOW[1]) / 2, -D / 2, 0, sheerMap, 0.7, false, [1.3, 1.3], true, Y0, Y1);
      windowUnit(BED_WINDOW[1] - BED_WINDOW[0], DEEP, W / 2, (BED_WINDOW[0] + BED_WINDOW[1]) / 2, -Math.PI / 2, sheerMap, 0.72, true, [1.4, 1.3], false, Y0, Y1);
      // the door from the meadow, hung on its south side, swinging in; it starts shut
      doorTrim('x', -D / 2, MEADOW_DOOR);
      door(doorLeaf(MEADOW_DOOR[1] - 0.02, -D / 2 + 0.03, MEADOW_DOOR[1] - MEADOW_DOOR[0] - 0.02, 0), Math.PI, 1.5 * Math.PI - 0.12, false);
      // ---------- living room: TV on a console against the east wall ----------
      {
        const g = group(U(0.245), 0, -D / 2 + 0.22);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.02, 0.012, 0.14, gold, sx * 0.66, 0.07, sz * 0.14, g);
        soft(1.5, 0.36, 0.4, 0.04, paint(P.white), 0, 0.14 + 0.18, 0, g);
        for (const sx of [-1, 1]) {
          soft(0.68, 0.26, 0.02, 0.01, paint(P.pink), sx * 0.36, 0.32, 0.205, g);
          ball(0.018, gold, sx * 0.36, 0.32, 0.225, g);
        }
        soft(0.34, 0.02, 0.2, 0.008, paint(0x3a3a40), 0, 0.51, -0.02, g);                         // TV foot
        cyl(0.022, 0.022, 0.2, chrome, 0, 0.61, -0.04, g);
        soft(1.2, 0.7, 0.045, 0.012, mat(0x1d1d22, null, { roughness: 0.3 }), 0, 1.06, -0.04, g);   // TV
        flat(1.16, 0.66, mat(0x07080b, null, { roughness: 0.06 }), 0, 1.06, -0.016, g);            // screen, switched off
      }

      // ---------- the flower rug, the sofa on it facing the TV ----------
      {
        const rx = U(0.245), rz = -1.25, rw = 2.8, rd = 2.0;
        soft(rw, 0.014, rd, 0.007, mat(0xf2a9bb), rx, 0.007, rz).castShadow = false;
        const top = add(new THREE.PlaneGeometry(rw - 0.02, rd - 0.02), mat(0xffffff, rugTex, { roughness: 1 }), rx, 0.0145, rz);
        top.rotation.x = -Math.PI / 2;
        top.castShadow = false;
        fluff([top], { length: 0.01, layers: 8, strand: 0.0035, curl: 0.3, shade: 0.8, uvSize: [rw, rd] });
      }
      {
        // L-shaped, facing north, the chaise (the leg-rest) on its left, which is the west end
        const fabric = velvet(0xd9c8f0);
        const x0 = -3.35, x1 = -0.95, z0 = -1.15, z1 = -0.25, chaiseX = -2.55, chaiseZ = -1.95, arm = 0.2, backT = 0.2;
        for (const [x, z] of [[x0 + 0.08, chaiseZ + 0.08], [chaiseX - 0.08, chaiseZ + 0.08], [x0 + 0.08, z1 - 0.08], [x1 - 0.08, z1 - 0.08], [x1 - 0.08, z0 + 0.08]])
          cyl(0.025, 0.017, 0.08, gold, x, 0.04, z);
        soft(x1 - x0, 0.24, z1 - z0, 0.06, fabric, (x0 + x1) / 2, 0.2, (z0 + z1) / 2);                  // base, main run
        soft(chaiseX - x0, 0.24, z0 - chaiseZ + 0.02, 0.06, fabric, (x0 + chaiseX) / 2, 0.2, (chaiseZ + z0) / 2 - 0.01);   // base, chaise
        soft(x1 - x0, 0.42, backT, 0.08, fabric, (x0 + x1) / 2, 0.32 + 0.21, z1 - backT / 2);             // back
        soft(arm, 0.32, z1 - z0, 0.09, fabric, x1 - arm / 2, 0.32 + 0.16, (z0 + z1) / 2);                 // arm, east end
        const seatY = 0.32, seatT = 0.14;
        const seat = (w, d, x, z) => add(pillowGeo(w, d, seatT), fabric, x, seatY + seatT * 0.45, z);
        const seatD = z1 - backT - z0;
        seat((x1 - arm - chaiseX) / 2 - 0.01, seatD, chaiseX + (x1 - arm - chaiseX) / 4, z0 + seatD / 2);
        seat((x1 - arm - chaiseX) / 2 - 0.01, seatD, chaiseX + 3 * (x1 - arm - chaiseX) / 4, z0 + seatD / 2);
        seat(chaiseX - x0 - 0.02, z1 - backT - chaiseZ, (x0 + chaiseX) / 2, (chaiseZ + z1 - backT) / 2);
        // back cushions, standing on the seat and leaning on the back
        const backTilt = -Math.PI / 2 + 0.18, cy = seatY + seatT + 0.2;
        for (const x of [-2.92, -2.22, -1.52]) {
          const c = add(pillowGeo(0.66, 0.42, 0.18), fabric, x, cy, z1 - backT - 0.1);
          c.rotation.x = backTilt;
        }
        // four throw cushions in front of them, spaced apart: a heart, a round one, a kitten face, a star
        const front = z1 - backT - 0.1 - 0.17, lean = -0.2, sitY = seatY + seatT;
        const heart = add(puffed(heartShape(0.36), 0.05, 0.035), velvet(0xf7a8bd), -2.98, sitY + 0.17, front);
        heart.rotation.set(-lean, Math.PI, 0);
        const round = ball(1, velvet(0xbfe6d6), -2.42, sitY + 0.16, front, scene, 0.16, 0.16, 0.06);
        round.rotation.x = lean;
        ball(0.02, gold, -2.42, sitY + 0.16 + 0.012, front - 0.062, scene);
        const bunny = add(pillowGeo(0.32, 0.32, 0.12), mat(0xffffff, bunnyFaceTex), -1.88, sitY + 0.16, front);
        bunny.rotation.set(-Math.PI / 2 - lean, 0, Math.PI);                                              // face to the room
        const star = add(puffed(starShape(0.16, 0.52), 0.05, 0.03), velvet(0xfbe7a6), -1.4, sitY + 0.16, front);
        star.rotation.set(-lean, Math.PI, 0);
        fluff([bunny], { length: 0.006, layers: 7, strand: 0.0018, shade: 0.8, uvSize: [0.32, 0.32] });
      }

      // ---------- the living-room window: tied-back curtains, and a mushroom lamp beside it ----------
      {
        const g = group(LIVING_WINDOW[1] + 0.5, 0, -D / 2 + 0.3);
        cyl(0.15, 0.17, 0.03, paint(P.white), 0, 0.015, 0, g);
        cyl(0.018, 0.018, 1.22, paint(P.white), 0, 0.63, 0, g);
        const shade = shadeMat(0xffffff, dotsTex('#f7b9c8', '#ffffff', 6, 2)), bulb = bulbMat();
        add(turn([[0.24, 0], [0.235, 0.03], [0.2, 0.12], [0.13, 0.19], [0.05, 0.22], [0, 0.225]], 48), shade, 0, 1.22, 0, g);
        ball(0.05, bulb, 0, 1.22, 0, g);
        lamp(g.position.x, 1.15, g.position.z, { hit: [0.26, 1.48], shades: [shade], bulb, power: 1.6 });
      }

      // ---------- kitchen along the west wall: cooktop, sink, mint cupboards ----------
      {
        const z0 = V(0.54), z1 = V(0.81), L = z1 - z0, dep = 0.6, top = 0.9;
        // turned so the cupboard fronts face east; local x runs north (+) to south (-)
        const g = group(-W / 2 + dep / 2, 0, (z0 + z1) / 2, Math.PI / 2);
        box(L, 0.08, dep - 0.06, paint(0xe9e2da), 0, 0.04, -0.03, g);
        soft(L, top - 0.12, dep - 0.02, 0.02, paint(P.mint), 0, 0.08 + (top - 0.12) / 2, -0.01, g);
        for (let i = 0; i < 3; i++) {
          const dx = (i + 0.5) * L / 3 - L / 2;
          soft(L / 3 - 0.03, top - 0.18, 0.02, 0.01, paint(0xcdeee0), dx, 0.08 + (top - 0.12) / 2, dep / 2 - 0.005, g);
          ball(0.017, gold, dx + (i === 1 ? 0 : -Math.sign(dx) * (L / 6 - 0.07)), top - 0.2, dep / 2 + 0.02, g);
        }
        soft(L + 0.02, 0.04, dep + 0.02, 0.012, mat(0xfefcf9, null, { roughness: 0.25 }), 0, top - 0.02, 0, g);
        // cooktop at the north end, with the kettle on it
        const cx = L / 2 - 0.34;
        box(0.55, 0.008, 0.46, mat(0x111114, null, { roughness: 0.08 }), cx, top + 0.004, 0, g);
        for (const dx of [-0.13, 0.13]) {
          const ring = add(new THREE.RingGeometry(0.06, 0.075, 40), mat(0x55555c, null, { roughness: 0.4 }), cx + dx, top + 0.009, 0.03, g);
          ring.rotation.x = -Math.PI / 2;
        }
        const kettle = group(cx + 0.13, top + 0.01, 0.03, 0, g);
        add(turn([[0, 0], [0.075, 0], [0.085, 0.06], [0.07, 0.13], [0.03, 0.155], [0, 0.16]]), paint(P.pink), 0, 0, 0, kettle);
        ball(0.016, paint(P.white), 0, 0.165, 0, kettle);
        const handle = add(new THREE.TorusGeometry(0.05, 0.009, 8, 24, Math.PI), paint(P.white), 0, 0.15, 0, kettle);
        handle.rotation.y = Math.PI / 2;
        cyl(0.008, 0.016, 0.09, paint(P.pink), 0, 0.09, 0.09, kettle).rotation.x = 0.9;
        // sink with a gold swan-neck tap
        const sx = -0.15;
        soft(0.5, 0.012, 0.38, 0.05, mat(0xb9c2ca, null, { metalness: 0.8, roughness: 0.3 }), sx, top + 0.002, 0.02, g);
        soft(0.42, 0.006, 0.3, 0.04, mat(0x6e7780, null, { metalness: 0.8, roughness: 0.35 }), sx, top + 0.008, 0.02, g);
        cyl(0.015, 0.018, 0.25, gold, sx, top + 0.125, -0.22, g);
        add(new THREE.TorusGeometry(0.07, 0.012, 10, 24, Math.PI), gold, sx, top + 0.25, -0.15, g).rotation.y = Math.PI / 2;
        // an open shelf above, with jars and plates
        const shelfY = 1.55;
        soft(L * 0.8, 0.03, 0.22, 0.01, paint(P.white), 0, shelfY, -dep / 2 + 0.11, g);
        [[P.pink, -0.5], [P.mint, -0.36], [P.butter, -0.22]].forEach(([c, x]) => {
          cyl(0.045, 0.045, 0.12, mat(0xfafcff, null, { roughness: 0.1 }), x, shelfY + 0.075, -dep / 2 + 0.11, g);
          cyl(0.048, 0.048, 0.025, paint(c), x, shelfY + 0.15, -dep / 2 + 0.11, g);
        });
        for (let i = 0; i < 4; i++) cyl(0.1, 0.08, 0.014, porcelain, 0.3, shelfY + 0.022 + i * 0.016, -dep / 2 + 0.12, g);
      }

      // ---------- fridge in the south-west corner: round-shouldered and pink ----------
      {
        const g = group(-W / 2 + 0.36, 0, V(0.885), Math.PI / 2);
        for (const sx of [-1, 1]) cyl(0.025, 0.025, 0.05, chrome, sx * 0.25, 0.025, 0.2, g);
        soft(0.66, 1.6, 0.64, 0.14, paint(0xf7b9c8), 0, 0.85, 0, g);
        box(0.62, 0.012, 0.012, paint(0xe8a3b5), 0, 1.17, 0.32, g);                                // where the two doors meet
        for (const [y, h] of [[1.42, 0.3], [0.8, 0.42]]) soft(0.035, h, 0.04, 0.015, chrome, 0.24, y, 0.34, g);
        flat(0.12, 0.03, mat(0xffffff, null, { metalness: 0.6, roughness: 0.3 }), 0, 1.5, 0.322, g);
        // magnets on the door: a heart and a strawberry-pink star
        const magnet = add(puffed(heartShape(0.06), 0.01, 0.006), paint(0xe96f8f), -0.12, 1.3, 0.335, g);
        const mag2 = add(puffed(starShape(0.035), 0.01, 0.005), paint(P.butter), -0.03, 1.36, 0.335, g);
        void magnet; void mag2;
      }

      // ---------- dining table: four places, four pastel chairs ----------
      function chair(x, z, rotY, color) {
        const g = group(x, 0, z, rotY), m = paint(color);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const leg = cyl(0.018, 0.013, 0.44, oak, sx * 0.16, 0.22, sz * 0.16, g);
          leg.rotation.set(-sz * 0.06, 0, sx * 0.06);
        }
        soft(0.42, 0.05, 0.42, 0.02, m, 0, 0.465, 0, g);
        soft(0.36, 0.035, 0.36, 0.015, paint(P.cream), 0, 0.505, 0.01, g);                         // seat pad
        for (const sx of [-1, 1]) cyl(0.014, 0.014, 0.34, m, sx * 0.17, 0.66, -0.19, g).rotation.x = -0.12;
        const back = soft(0.42, 0.2, 0.04, 0.02, m, 0, 0.8, -0.215, g);
        back.rotation.x = -0.12;
      }
      {
        const cx = U(0.325), cz = V(0.685), tw = 0.9, td = 1.3, ty = 0.75;
        soft(tw, 0.045, td, 0.02, paint(P.white), cx, ty, cz);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.03, 0.018, ty - 0.02, oak, cx + sx * (tw / 2 - 0.08), (ty - 0.02) / 2, cz + sz * (td / 2 - 0.1));
        const places = [[-1, -1, P.pink], [-1, 1, P.mint], [1, -1, P.lilac], [1, 1, P.butter]];
        for (const [sx, sz, color] of places) {
          const px = cx + sx * 0.24, pz = cz + sz * 0.32;
          box(0.26, 0.004, 0.34, paint(color), px, ty + 0.025, pz);                                    // placemat
          add(turn([[0, 0], [0.07, 0], [0.11, 0.012], [0.115, 0.016], [0.1, 0.014], [0, 0.006]]), porcelain, px, ty + 0.027, pz);
          chair(cx + sx * 0.64, pz, sx < 0 ? Math.PI / 2 : -Math.PI / 2, color);
        }
        // a little vase of tulips in the middle
        const v = group(cx, ty + 0.023, cz);
        add(turn([[0, 0], [0.035, 0], [0.045, 0.05], [0.025, 0.11], [0.03, 0.13]]), mat(0xc6e2f5, null, { roughness: 0.15 }), 0, 0, 0, v);
        [[0.0, 0.32, 0x000000, 0xf47aa0], [0.05, 0.28, 0, 0xffd76a], [-0.045, 0.27, 0, 0xf7a8bd]].forEach(([dx, h, , c]) => {
          const st = cyl(0.004, 0.004, h - 0.1, leafGreen, dx / 2, 0.1 + (h - 0.1) / 2, 0, v);
          st.rotation.z = -dx * 2;
          ball(1, paint(c), dx, h, 0, v, 0.022, 0.032, 0.022);
        });
      }

      // ---------- the front door, with the "Hi" mat inside it ----------
      // Door and closet are built from inward-facing sheets, like the outer walls,
      // so from outside the cut-away they vanish along with the south wall.
      {
        const x = (FRONT_DOOR[0] + FRONT_DOOR[1]) / 2, w = FRONT_DOOR[1] - FRONT_DOOR[0], z = D / 2;
        const face = group(x, 0, z - 0.03, Math.PI);                       // local +z faces into the room
        flat(w - 0.04, DOOR_H - 0.02, paint(P.mint), 0, (DOOR_H - 0.02) / 2, 0, face);
        for (const y of [0.55, 1.45]) flat(w - 0.3, 0.6, paint(0xcdeee0), 0, y, 0.004, face);
        for (const s of [-1, 1]) flat(0.07, DOOR_H + 0.06, trim, s * (w / 2 + 0.035), (DOOR_H + 0.06) / 2, 0.012, face);
        flat(w + 0.21, 0.07, trim, 0, DOOR_H + 0.035, 0.012, face);
        ball(0.03, gold, w / 2 - 0.12, 1.0, 0.035, face);
        add(new THREE.ShapeGeometry(heartShape(0.22), 24), paint(0xf7a8bd), 0, 1.9, 0.008, face);   // flat, like the door
        const mat_ = add(new THREE.PlaneGeometry(0.78, 0.48), mat(0xffffff, hiTex, { roughness: 1 }), x, 0.012, z - 0.42);
        mat_.rotation.x = -Math.PI / 2;
        mat_.castShadow = false;
        soft(0.8, 0.01, 0.5, 0.004, mat(0xc7a676), x, 0.005, z - 0.42).castShadow = false;
        fluff([mat_], { length: 0.006, layers: 6, strand: 0.003, shade: 0.75, uvSize: [0.78, 0.48] });
      }

      // ---------- the closet built into the south wall ----------
      {
        const x0 = U(0.19), x1 = U(0.30), w = x1 - x0;
        const face = group((x0 + x1) / 2, 0, D / 2 - 0.004, Math.PI);
        flat(w + 0.12, 2.2, trim, 0, 1.1, 0, face);
        for (const s of [-1, 1]) {
          flat(w / 2 - 0.02, 2.06, paint(P.cream), s * w / 4, 1.08, 0.004, face);
          for (const y of [0.55, 1.5]) flat(w / 2 - 0.14, 0.7, paint(P.blush), s * w / 4, y, 0.008, face);
          ball(0.022, gold, s * 0.05, 1.05, 0.03, face);
        }
      }

      // ---------- bedroom: a loft bed over a desk, against the east wall ----------
      {
        const bx0 = 3.2, bx1 = W / 2 - 0.03, bz0 = -D / 2 + 0.08, bz1 = -0.93, plat = 1.45;
        const mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2, frame = paint(P.white);
        for (const x of [bx0 + 0.03, bx1 - 0.03]) for (const z of [bz0 + 0.03, bz1 - 0.03]) soft(0.06, 2.05, 0.06, 0.012, frame, x, 1.025, z);
        for (const x of [bx0 + 0.03, bx1 - 0.03]) soft(0.05, 0.12, bz1 - bz0, 0.01, frame, x, plat, mz);
        for (const z of [bz0 + 0.03, bz1 - 0.03]) soft(bx1 - bx0, 0.12, 0.05, 0.01, frame, mx, plat, z);
        box(bx1 - bx0 - 0.08, 0.03, bz1 - bz0 - 0.08, oak, mx, plat + 0.05, mz);
        slab(bx1 - bx0 - 0.1, 0.16, bz1 - bz0 - 0.1, 0.05, [cream, cream], mx, plat + 0.065, mz);
        const mattTop = plat + 0.225;
        // guard rails: the west side is left open at the ladder
        const railY = plat + 0.38;
        soft(0.04, 0.05, bz1 - bz0 - 0.5, 0.01, frame, bx0 + 0.03, railY, bz0 + (bz1 - bz0 - 0.5) / 2);
        for (const z of [bz0 + 0.03, bz1 - 0.03]) soft(bx1 - bx0, 0.05, 0.04, 0.01, frame, mx, railY, z);
        for (let z = bz0 + 0.3; z < bz1 - 0.5; z += 0.3) soft(0.03, railY - plat, 0.03, 0.008, frame, bx0 + 0.03, (railY + plat) / 2, z);
        // the ladder, at the south end, as drawn
        const lz0 = bz1 - 0.44, lz1 = bz1 - 0.06, lx = bx0 - 0.03;
        for (const z of [lz0, lz1]) soft(0.05, railY, 0.05, 0.01, frame, lx, railY / 2, z);
        for (let y = 0.3; y < plat; y += 0.3) soft(0.07, 0.04, lz1 - lz0, 0.01, oak, lx, y, (lz0 + lz1) / 2);
        // bedding: a plump pink duvet with hearts, a dotty pillow, and her chick
        const duvet = add(pillowGeo(bx1 - bx0 - 0.06, 1.42, 0.13), mat(0xffffff, duvetTex), mx, mattTop + 0.045, bz1 - 0.06 - 0.71);
        const pillow = add(pillowGeo(0.62, 0.4, 0.15), mat(0xffffff, dotsTex('#ffffff', '#f7b9c8', 2)), mx, mattTop + 0.06, bz0 + 0.3);
        fluff([duvet], { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [bx1 - bx0 - 0.06, 1.42] });
        fluff([pillow], { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [0.62, 0.4] });
        chickToy(mx - 0.08, mattTop + 0.07, bz0 + 0.66, -Math.PI / 2 + 0.35);
        // a floating shelf of books on the wall above the bed
        const shelfY = 2.22;
        soft(0.22, 0.03, 0.95, 0.008, paint(P.white), W / 2 - 0.11, shelfY, mz);
        let z = mz - 0.42;
        for (const [c, h, t] of [[P.pink, 0.21, 0.04], [P.lilac, 0.19, 0.03], [P.mint, 0.23, 0.045], [P.butter, 0.18, 0.03], [P.sky, 0.21, 0.035], [0xf7a8bd, 0.2, 0.04]]) {
          book(0.16, h, t, c, W / 2 - 0.11, shelfY + 0.015, z + t / 2, 0);
          z += t + 0.005;
        }
        const heartOnShelf = add(puffed(heartShape(0.1), 0.03, 0.015), paint(0xf47aa0), W / 2 - 0.11, shelfY + 0.065, mz + 0.2);
        heartOnShelf.rotation.y = -Math.PI / 2;

        // the desk underneath: three drawers, a plant in a wavy pot, a pencil cup, a desk lamp plugged into the wall
        const dx0 = W / 2 - 0.6, dz0 = -2.6, dz1 = -1.2, dTop = 0.75, dcx = (dx0 + W / 2) / 2, dcz = (dz0 + dz1) / 2;
        soft(0.6, 0.035, dz1 - dz0, 0.012, paint(P.white), dcx, dTop, dcz);
        soft(0.56, 0.13, dz1 - dz0 - 0.04, 0.012, paint(P.white), dcx, dTop - 0.085, dcz);
        for (let i = 0; i < 3; i++) {
          const z = dz0 + (i + 0.5) * (dz1 - dz0) / 3;
          soft(0.02, 0.1, (dz1 - dz0) / 3 - 0.04, 0.008, paint(P.lilac), dx0 - 0.002, dTop - 0.085, z);
          ball(0.014, gold, dx0 - 0.02, dTop - 0.085, z);
        }
        for (const x of [dx0 + 0.04, W / 2 - 0.04]) for (const z of [dz0 + 0.04, dz1 - 0.04]) cyl(0.02, 0.016, dTop - 0.02, paint(P.white), x, (dTop - 0.02) / 2, z);
        const surface = dTop + 0.018;
        potPlant(dcx + 0.08, surface, dz0 + 0.2, 0.07, 0.12, mat(0xffffff, wavyTex), 9, 0.2, 0.3);
        const cup = group(dcx + 0.1, surface, dz0 + 0.55);
        cyl(0.04, 0.036, 0.1, paint(P.mint), 0, 0.05, 0, cup);
        [[0xf7a8bd, 0.012, 0.012, 0.15], [0xfbe7a6, -0.012, 0.01, -0.1], [0xc6e2f5, 0, -0.014, 0.05], [0xd9c8f0, 0.016, -0.006, 0.2]].forEach(([c, x, z, lean]) => {
          const p = cyl(0.004, 0.004, 0.17, paint(c), x, 0.11, z, cup);
          p.rotation.set(lean, 0, -lean * 0.6);
        });
        // articulated lamp: base, two arms, a cone shade, all in pink
        const lampMat = paint(0xf7a8bd), deskLamp = group(dcx + 0.12, surface, dz1 - 0.3);
        cyl(0.06, 0.07, 0.02, lampMat, 0, 0.01, 0, deskLamp);
        const arm1 = cyl(0.009, 0.009, 0.3, lampMat, -0.05, 0.16, 0, deskLamp); arm1.rotation.z = 0.35;
        const arm2 = cyl(0.009, 0.009, 0.26, lampMat, -0.17, 0.33, 0, deskLamp); arm2.rotation.z = -1.0;
        ball(0.016, gold, -0.1, 0.3, 0, deskLamp);
        const deskShade = shadeMat(0xf7a8bd), deskBulb = bulbMat();
        const head = add(turn([[0.07, 0], [0.065, 0.02], [0.03, 0.08], [0.016, 0.09]], 32), deskShade, -0.29, 0.36, 0, deskLamp);
        head.rotation.z = 2.2;
        ball(0.022, deskBulb, -0.27, 0.33, 0, deskLamp);
        deskLamp.updateMatrixWorld(true);
        const glowAt = nr.worldToLocal(deskLamp.localToWorld(new THREE.Vector3(-0.27, 0.3, 0)));   // in her home's coordinates
        lamp(glowAt.x, glowAt.y, glowAt.z, { hit: [0.2, surface + 0.5], shades: [deskShade], bulb: deskBulb, power: 0.5, distance: 2.5 });
        // its cable runs to a socket on the wall, as in the sketch
        const socketZ = dz1 + 0.12;
        flat(0.08, 0.08, paint(P.white), 0, 0, 0, group(W / 2 - 0.003, 0.35, socketZ, -Math.PI / 2));
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dcx + 0.17, surface + 0.01, dz1 - 0.3), new THREE.Vector3(W / 2 - 0.03, surface + 0.01, dz1 - 0.2),
          new THREE.Vector3(W / 2 - 0.02, 0.6, dz1 - 0.02), new THREE.Vector3(W / 2 - 0.015, 0.38, socketZ),
        ]);
        add(new THREE.TubeGeometry(path, 40, 0.004, 6), paint(0xf7a8bd), 0, 0, 0);
      }

      // ---------- the rest of the bedroom ----------
      {
        // a standing lamp in the corner by the partition, lilac
        const g = group(1.45, 0, -D / 2 + 0.35);
        cyl(0.13, 0.15, 0.025, paint(P.white), 0, 0.012, 0, g);
        cyl(0.015, 0.015, 1.4, gold, 0, 0.72, 0, g);
        const floorShade = shadeMat(0xd9c8f0), floorBulb = bulbMat();
        add(new THREE.CylinderGeometry(0.17, 0.22, 0.28, 48, 1, true), floorShade, 0, 1.5, 0, g);
        ball(0.04, floorBulb, 0, 1.44, 0, g);
        lamp(1.45, 1.42, -D / 2 + 0.35, { hit: [0.24, 1.66], shades: [floorShade], bulb: floorBulb, power: 1.4 });
        // a plant in a spotty pot, by the bed
        potPlant(U(0.845), 0, -D / 2 + 0.34, 0.19, 0.34, mat(0xffffff, dotsTex('#ffffff', '#f4a6ba', 4, 2)), 15, 0.6, 0.22);
        // the print on the partition
        picture(printTex, 0.5, 0.65, 0.035, paint(P.pink), group(PX + T / 2 + 0.004, 1.55, V(0.23), Math.PI / 2));
        // a low dresser against the bathroom wall, a round mirror and a jewellery box on it
        const dw = U(0.79) - U(0.67);
        drawers(dw, 0.8, 0.45, 2, 2, (U(0.67) + U(0.79)) / 2, PZ - T / 2 - 0.235, Math.PI, paint(P.butter), paint(P.cream));
        const top = 0.8, mx = (U(0.67) + U(0.79)) / 2 + 0.22, mz = PZ - T / 2 - 0.25;
        cyl(0.05, 0.06, 0.015, gold, mx, top + 0.008, mz);
        cyl(0.008, 0.008, 0.12, gold, mx, top + 0.07, mz);
        const frame = add(new THREE.TorusGeometry(0.11, 0.012, 12, 40), gold, mx, top + 0.24, mz);
        void frame;
        add(new THREE.CircleGeometry(0.105, 40), mat(0xdfe6ee, null, { metalness: 1, roughness: 0.04 }), mx, top + 0.24, mz - 0.003).rotation.y = Math.PI;
        soft(0.16, 0.08, 0.11, 0.02, paint(0xf7a8bd), mx - 0.45, top + 0.04, mz);
        const lidHeart = add(puffed(heartShape(0.06), 0.01, 0.006), gold, mx - 0.45, top + 0.087, mz);
        lidHeart.rotation.x = -Math.PI / 2;
      }

      // ---------- bathroom ----------
      // mint-and-white tiles up the walls to shoulder height
      {
        const tileH = 1.25, wallTile = (len, x, z, rotY) => {
          const m = add(new THREE.PlaneGeometry(len, tileH), mat(0xffffff, tileTex(len / 0.6, tileH / 0.6), { roughness: 0.2 }), x, tileH / 2, z);
          m.rotation.y = rotY;
          m.castShadow = false;
        };
        wallTile(D / 2 - PZ - T / 2, W / 2 - 0.004, (PZ + T / 2 + D / 2) / 2, -Math.PI / 2);   // east wall
        wallTile(W / 2 - PX - T / 2, (PX + T / 2 + W / 2) / 2, D / 2 - 0.004, Math.PI);         // south wall
        wallTile(D / 2 - PZ - T / 2, PX + T / 2 + 0.004, (PZ + T / 2 + D / 2) / 2, Math.PI / 2); // partition, bath side
      }
      // a freestanding oval tub on gold feet, full of water and a few bubbles
      {
        const tx = PX + T / 2 + 0.47, tz = V(0.82), tw = 0.76, td = 1.5, r = 0.36, base = 0.08, rim = 0.58;
        const rounded = (w, d, rr) => {
          const s = new THREE.Shape(), a = -w / 2, b = -d / 2;
          s.moveTo(a + rr, b); s.lineTo(a + w - rr, b); s.quadraticCurveTo(a + w, b, a + w, b + rr);
          s.lineTo(a + w, b + d - rr); s.quadraticCurveTo(a + w, b + d, a + w - rr, b + d);
          s.lineTo(a + rr, b + d); s.quadraticCurveTo(a, b + d, a, b + d - rr);
          s.lineTo(a, b + rr); s.quadraticCurveTo(a, b, a + rr, b);
          return s;
        };
        const ring = rounded(tw, td, r);
        ring.holes.push(rounded(tw - 0.1, td - 0.1, r - 0.05));
        const shell = new THREE.ExtrudeGeometry(ring, { depth: rim - base, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3, curveSegments: 24 });
        shell.rotateX(-Math.PI / 2);
        add(shell, porcelain, tx, base, tz);
        slab(tw - 0.08, 0.03, td - 0.08, r - 0.04, [porcelain, porcelain], tx, base, tz);
        const water = add(new THREE.ShapeGeometry(rounded(tw - 0.1, td - 0.1, r - 0.05), 24), mat(0xbfe4ef, null, { roughness: 0.04, metalness: 0.1 }), tx, rim - 0.1, tz);
        water.rotation.x = -Math.PI / 2;
        water.castShadow = false;
        for (let i = 0; i < 26; i++) ball(0.02 + rand() * 0.03, mat(0xffffff, null, { roughness: 0.3 }), tx + (rand() - 0.5) * 0.5, rim - 0.1, tz + (rand() - 0.5) * 1.1, scene, 1, 0.6, 1);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) ball(0.04, gold, tx + sx * (tw / 2 - 0.12), 0.04, tz + sz * (td / 2 - 0.2));
        // a gold floor-standing tap at the north end, arching over the rim
        const spout = new THREE.CatmullRomCurve3([
          new THREE.Vector3(tx, 0, tz - td / 2 - 0.07), new THREE.Vector3(tx, 0.8, tz - td / 2 - 0.07),
          new THREE.Vector3(tx, 0.86, tz - td / 2 + 0.02), new THREE.Vector3(tx, 0.74, tz - td / 2 + 0.12),
        ]);
        add(new THREE.TubeGeometry(spout, 40, 0.016, 10), gold, 0, 0, 0);
      }
      {
        // the fringed bath mat
        const top = add(new THREE.PlaneGeometry(0.9, 0.6), mat(0xffffff, dotsTex('#f7b9c8', '#fbd3dd', 3, 2), { roughness: 1 }), U(0.835), 0.006, V(0.765));
        top.rotation.x = -Math.PI / 2;
        top.castShadow = false;
        fluff([top], { length: 0.012, layers: 8, strand: 0.004, curl: 0.4, shade: 0.75, uvSize: [0.9, 0.6] });
      }
      {
        // pedestal basin on the east wall, a round gold mirror above it
        const x = W / 2 - 0.27, z = V(0.75);
        add(turn([[0.07, 0], [0.09, 0.02], [0.06, 0.4], [0.07, 0.68], [0.1, 0.72]], 32), porcelain, x, 0, z);
        add(turn([[0, 0.7], [0.12, 0.7], [0.2, 0.76], [0.24, 0.84], [0.25, 0.86], [0.22, 0.86], [0.18, 0.8], [0, 0.78]], 48), porcelain, x, 0, z);
        cyl(0.012, 0.014, 0.14, gold, x + 0.2, 0.92, z, scene);
        cyl(0.009, 0.009, 0.11, gold, x + 0.15, 0.98, z, scene).rotation.z = Math.PI / 2;
        const mirror = group(W / 2 - 0.006, 1.55, z, -Math.PI / 2);
        add(new THREE.TorusGeometry(0.27, 0.025, 14, 64), gold, 0, 0, 0.02, mirror);
        flat(0.5, 0.5, mat(0xdfe6ee, null, { metalness: 1, roughness: 0.04 }), 0, 0, 0.004, mirror).geometry = new THREE.CircleGeometry(0.265, 64);
      }
      {
        // the toilet in the south-east corner, facing west
        const g = group(W / 2 - 0.36, 0, V(0.92), -Math.PI / 2);
        add(turn([[0.11, 0], [0.13, 0.02], [0.12, 0.2], [0.17, 0.36], [0.19, 0.4], [0, 0.4]], 40), porcelain, 0, 0, 0.04, g).scale.z = 1.3;
        const seat = add(new THREE.TorusGeometry(0.15, 0.03, 12, 40), paint(P.pink), 0, 0.42, 0.06, g);
        seat.rotation.x = Math.PI / 2; seat.scale.y = 1.25;
        soft(0.4, 0.36, 0.16, 0.05, porcelain, 0, 0.62, -0.24, g);                                   // cistern
        ball(0.022, gold, 0.1, 0.81, -0.24, g);
      }
      {
        // the shower in the middle of the south wall: a tray, a glass screen, a rain head
        const x0 = U(0.775), x1 = U(0.875) + 0.05, z0 = V(0.855), z1 = D / 2 - 0.02;
        slab(x1 - x0, 0.06, z1 - z0, 0.04, [porcelain, porcelain], (x0 + x1) / 2, 0, (z0 + z1) / 2);
        cyl(0.03, 0.03, 0.004, chrome, (x0 + x1) / 2, 0.062, (z0 + z1) / 2);
        // a glass enclosure you can actually see: faintly aqua glass with a frosted band
        // across it, every edge framed in gold, fixed panels on three sides and a hinged door
        const glassTint = new THREE.MeshPhysicalMaterial({ color: 0xcdeeea, roughness: 0.08, transparent: true, opacity: 0.34, envMapIntensity: 2.5, side: THREE.DoubleSide, depthWrite: false });
        const frost = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
        const gh = 1.95, gy = 0.06 + gh / 2;
        const glassPanel = (w, cx, cz, rotY, parent) => {
          const g = group(cx, gy, cz, rotY, parent);
          for (const [geo, m, y] of [[new THREE.PlaneGeometry(w, gh), glassTint, 0], [new THREE.PlaneGeometry(w - 0.03, 0.3), frost, 0.08]]) {
            const pane = add(geo, m, 0, y, 0, g);
            pane.castShadow = false;
            hideFromAO.push(pane);
          }
          for (const sgn of [-1, 1]) {
            soft(0.022, gh, 0.022, 0.006, gold, sgn * w / 2, 0, 0, g);
            soft(w, 0.022, 0.022, 0.006, gold, 0, sgn * gh / 2, 0, g);
          }
          return g;
        };
        const doorW = 0.5;
        glassPanel(x1 - x0 - doorW, x0 + doorW + (x1 - x0 - doorW) / 2, z0, 0);            // facing the room, fixed
        glassPanel(z1 - z0, x0, (z0 + z1) / 2, Math.PI / 2);                               // the tub side
        glassPanel(z1 - z0, x1, (z0 + z1) / 2, Math.PI / 2);                               // the toilet side
        // the door, hinged at the corner and left a little open into the bathroom
        const hinge = group(x0, 0, z0, 0.45);
        glassPanel(doorW, doorW / 2, 0, 0, hinge);
        for (const sgn of [-1, 1]) soft(0.018, 0.32, 0.018, 0.006, gold, doorW - 0.07, gy, sgn * 0.035, hinge);   // handle, both sides
        cyl(0.012, 0.012, 2.0, chrome, (x0 + x1) / 2, 1.0, z1 - 0.04);
        cyl(0.12, 0.12, 0.02, chrome, (x0 + x1) / 2, 2.05, z1 - 0.18);
        cyl(0.01, 0.01, 0.15, chrome, (x0 + x1) / 2, 2.05, z1 - 0.1).rotation.x = Math.PI / 2;
        // a little caddy of pastel bottles
        soft(0.28, 0.02, 0.1, 0.006, chrome, x1 - 0.2, 1.1, z1 - 0.05);
        [[P.pink, 0.16], [P.mint, 0.13], [P.lilac, 0.18]].forEach(([c, h], i) => soft(0.06, h, 0.05, 0.02, paint(c), x1 - 0.29 + i * 0.08, 1.11 + h / 2, z1 - 0.05));
      }

    })();
    cur = root;
    for (const l of natLamps) setLamp(l, true);             // lit, so her home is not dark at dawn
    // ---- the outside of her house (plan coordinates) ----
    const { x0, x1, z0, z1 } = NAT, cxn = (x0 + x1) / 2, czn = (z0 + z1) / 2, EH = H + 0.15, side = yardMat(0xd8bcc6, sidingTex);   // a deeper blush: its east face takes the full sunrise
    const nameTex = (bg, fg) => tex(512, 128, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.font = 'bold 76px "Comic Sans MS", "Chalkboard SE", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('Natalie', w / 2, h / 2 + 4);
      g.fillStyle = '#fff6c8';
      for (const [x, y] of [[40, 40], [470, 90], [60, 100], [455, 30]]) { g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 6 : 14; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); }
    });
    const skin = (w, holes, x, z, rotY, local) => {
      const sh = new THREE.Shape(), dr = holes.find(h => h[2] === 0);
      sh.moveTo(-w / 2, 0);
      if (dr) { const [a, b] = [local(dr[0]), local(dr[1])].sort((p, q) => p - q); sh.lineTo(a, 0); sh.lineTo(a, dr[3]); sh.lineTo(b, dr[3]); sh.lineTo(b, 0); }
      sh.lineTo(w / 2, 0); sh.lineTo(w / 2, EH); sh.lineTo(-w / 2, EH); sh.closePath();
      for (const h of holes.filter(h => h[2] > 0)) { const [a, b] = [local(h[0]), local(h[1])].sort((p, q) => p - q), pa = new THREE.Path(); pa.moveTo(a, h[2]); pa.lineTo(a, h[3]); pa.lineTo(b, h[3]); pa.lineTo(b, h[2]); pa.closePath(); sh.holes.push(pa); }
      const geo = new THREE.ShapeGeometry(sh), uv = geo.attributes.uv, ps = geo.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, ps.getX(i), ps.getY(i));
      const m = add(geo, side, x, 0, z); m.rotation.y = rotY; m.castShadow = false;
    };
    // (her x -> plan z = -13.2 - x; her z -> plan x = 12.4 + z)
    skin(z1 - z0, [[-9.2, -10.1, 0, DOOR_H], [-12.36, -13.54, 0.75, 2.15], [-15.05, -16.05, 0.75, 2.15]], x0 - 0.004, czn, -Math.PI / 2, v => v - czn);   // east, facing the meadow
    skin(x1 - x0, [], cxn, z1 + 0.004, 0, v => v - cxn);                                                              // north
    skin(x1 - x0, [[11.8, 12.8, 0.75, 2.15]], cxn, z0 - 0.004, Math.PI, v => cxn - v);                                // south
    skin(z1 - z0, [[-13.03, -14.12, 0, DOOR_H]], x1 + 0.004, czn, Math.PI / 2, v => czn - v);                         // west, with her front door
    const trimW = yardMat(0xfdf8f2);
    for (const z of [z0 + 0.06, z1 - 0.06]) box(0.03, EH, 0.12, trimW, x0 - 0.02, EH / 2, z).castShadow = false;
    const plaque = add(new THREE.PlaneGeometry(0.8, 0.2), yardMat(0xffffff, nameTex('#fdf8f2', '#9b7bd8')), x0 - 0.012, DOOR_H + 0.22, -9.65);
    plaque.rotation.y = -Math.PI / 2; plaque.castShadow = false;
    const lgo = group(x0 - 0.04, 1.75, -10.4, -Math.PI / 2);
    box(0.1, 0.16, 0.06, gold, 0, 0, 0.03, lgo);
    add(new THREE.BoxGeometry(0.11, 0.16, 0.11), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, -0.02, 0.1, lgo);
    // the roof: ridge north to south, lilac shingles, gables at each end
    const quad = (pts, m, ru, rv, parent) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.length === 4 ? [0, 0, ru, 0, ru, rv, 0, rv] : [0, 0, ru, 0, ru / 2, rv], 2));
      g.setIndex(pts.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]);
      g.computeVertexNormals();
      return add(g, m, 0, 0, 0, parent);
    };
    const ov = 0.3, top = EH + 1.6, ra = z0 - ov, rb = z1 + ov, eave = EH - 0.1, sl = Math.hypot(cxn - (x0 - ov), top - eave);
    const roofM = yardMat(0xd4c2ff, shingleTex); roofM.side = THREE.DoubleSide;
    magicExtras.skins.push(side); magicExtras.roofs.push(roofM);
    quad([[x0 - ov, eave, ra], [x0 - ov, eave, rb], [cxn, top, rb], [cxn, top, ra]], roofM, (rb - ra) / 0.5, sl / 0.5, natRoof);
    quad([[x1 + ov, eave, ra], [x1 + ov, eave, rb], [cxn, top, rb], [cxn, top, ra]], roofM, (rb - ra) / 0.5, sl / 0.5, natRoof);
    const gm = yardMat(0xfff0f4); gm.side = THREE.DoubleSide;
    for (const z of [z0 - 0.004, z1 + 0.004]) quad([[x0, EH, z], [x1, EH, z], [cxn, top - 0.05, z]], gm, 1, 1, natRoof);
    box(0.06, 0.12, rb - ra, trimW, x0 - ov - 0.02, eave - 0.05, czn, natRoof);
    natRoof.traverse(o => { o.castShadow = false; });
    live.add(natRoof);
    yard.natalie = NAT;
  }
  // The back of the house, as it looks from the yard: clapboard with the back door in it,
  // a lamp by the door, window boxes, and a pink shingle roof with a chimney.
  // The outer walls are inward sheets that vanish from outside, so this skin faces out.
  // The roof would hide the rooms from the views above, so it shows only while the
  // camera is out in the yard (setOutdoors).
  const houseRoof = group(0, 0, 0), roofMats = [];
  let houseSkinMat = null;
  {
    const EH = H + 0.15, [d0, d1] = YARD_DOOR, sh = new THREE.Shape();
    const lx = v => XE / 2 - v;                                  // plan x to the skin's own x (it faces south)
    sh.moveTo(-XE / 2, 0); sh.lineTo(lx(d1), 0); sh.lineTo(lx(d1), DOOR_H); sh.lineTo(lx(d0), DOOR_H); sh.lineTo(lx(d0), 0);
    sh.lineTo(XE / 2, 0); sh.lineTo(XE / 2, EH); sh.lineTo(-XE / 2, EH); sh.closePath();
    const skinGeo = new THREE.ShapeGeometry(sh), uv = skinGeo.attributes.uv, ps = skinGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ps.getX(i), ps.getY(i));     // a metre of siding per tile
    const skin = add(skinGeo, yardMat(0xffffff, sidingTex), XE / 2, 0, -0.004);
    houseSkinMat = skin.material;
    skin.rotation.y = Math.PI;
    skin.castShadow = false;
    // corner boards
    const trimW = yardMat(0xfdf8f2);
    for (const x of [0.06, XE - 0.06]) box(0.12, EH, 0.03, trimW, x, EH / 2, -0.02).castShadow = false;
    // a lantern by the door, glowing
    const lg = group(d0 - 0.3, 1.75, -0.04);
    box(0.1, 0.16, 0.06, gold, 0, 0, -0.03, lg);
    add(new THREE.BoxGeometry(0.11, 0.16, 0.11), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, -0.02, -0.1, lg);
    // painted shutters with window boxes of flowers along the wall (the kitchen and the
    // sofa are against it inside, so these are blind windows, as on many old houses)
    const shut = yardMat(0xf2a9be), glassy = yardMat(0xbcd6e6), boxM = yardMat(0xfdf8f2);
    for (const cx of [2.0, 4.6, 6.6]) {
      box(0.9, 1.0, 0.02, glassy, cx, 1.5, -0.012).castShadow = false;
      box(0.98, 0.05, 0.04, trimW, cx, 2.02, -0.02); box(0.98, 0.05, 0.04, trimW, cx, 0.98, -0.02);
      for (const s of [-1, 1]) box(0.4, 1.06, 0.03, shut, cx + s * 0.68, 1.5, -0.025);
      box(0.96, 0.16, 0.18, boxM, cx, 0.88, -0.09);
      for (let k = 0; k < 7; k++) ball(0.05, yardMat([0xff8fb1, 0xfff1a8, 0xffffff, 0xc9a6ff][k % 4]), cx - 0.4 + k * 0.133, 0.99, -0.09);
    }

    // the roof: two pitched slopes over the front of the house, gables at each end, and a chimney
    const ov = 0.35, z0 = -0.45, zr = 2.0, z1 = ZL + 0.45, top = EH + 1.4, W = XE + 2 * ov;
    const slope = (za, ya, zb, yb) => {
      const L = Math.hypot(zb - za, yb - ya), t = shingleTex.clone();
      t.needsUpdate = true; t.repeat.set(W / 0.5, L / 0.5);
      const m = yardMat(0xffffff, t); m.side = THREE.DoubleSide; roofMats.push(m);
      const o = add(new THREE.PlaneGeometry(W, L), m, XE / 2, (ya + yb) / 2, (za + zb) / 2, houseRoof);
      o.rotation.x = Math.atan2(zb - za, yb - ya);
      o.castShadow = false;
    };
    slope(z0, EH - 0.1, zr, top);
    slope(z1, EH - 0.1, zr, top);
    const gableGeo = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-z0, EH), new THREE.Vector2(-z1, EH), new THREE.Vector2(-zr, top - 0.05)]));
    const gm = yardMat(0xfff1ea); gm.side = THREE.DoubleSide;
    for (const x of [0, XE]) add(gableGeo, gm, x, 0, 0, houseRoof).rotation.y = Math.PI / 2;
    const fasciaM = yardMat(0xfdf8f2);
    box(W, 0.12, 0.05, fasciaM, XE / 2, EH - 0.12, z0 - 0.02, houseRoof);
    const brick = yardMat(0xd98c8c);
    box(0.55, 1.6, 0.55, brick, 1.6, top - 0.2, 1.2, houseRoof);
    box(0.65, 0.1, 0.65, trimW, 1.6, top + 0.62, 1.2, houseRoof);
    houseRoof.traverse(o => { o.castShadow = false; });
    live.add(houseRoof);
    // everything behind the house's back wall, seen from the yard, is the view outside
    const behind = new THREE.Mesh(new THREE.PlaneGeometry(40, 22), portalMat);
    behind.position.set(XE / 2, 10.5, -0.03); behind.rotation.y = Math.PI; behind.renderOrder = -2;
    root.add(behind); hideFromAO.push(behind);
    outdoorOnly.push(behind, houseRoof, natRoof);
  }

  // ---------- the hallway from the living room to the main bedroom ----------
  soft(0.8, 0.012, 1.2, 0.004, mat(0xffffff, dotsTex('#f9c6d4', '#ffffff', 2, 3)), (XH + XB) / 2, 0.006, (ZL + ZM) / 2).castShadow = false;
  picture(printTex, 0.36, 0.47, 0.03, paint(P.white), group(XH + 0.006, 1.55, (ZL + ZM) / 2, Math.PI / 2));

  // ---------- the main bedroom ----------
  // 2: the wardrobe on the east wall
  wardrobe(1.1, 2.0, 0.58, 0.31, 6.15, Math.PI / 2, paint(P.white), paint(P.pink));
  // 1: the bed, its padded arch headboard under the window
  {
    const g = group(0, 0, 7.7, Math.PI / 2), L = 2.05, Wd = 1.6, z0 = 0.12, mid = z0 + L / 2;
    const hb = new THREE.Shape();
    hb.moveTo(-0.84, 0); hb.lineTo(0.84, 0); hb.lineTo(0.84, 0.78);
    hb.bezierCurveTo(0.84, 1.2, -0.84, 1.2, -0.84, 0.78); hb.closePath();
    add(new THREE.ExtrudeGeometry(hb, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 4, curveSegments: 24 }), velvet(0xf7b6c8), 0, 0.03, 0.04, g);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.025, 0.02, 0.08, gold, sx * (Wd / 2 - 0.04), 0.04, z0 + 0.06 + (sz + 1) / 2 * (L - 0.12), g);
    soft(Wd + 0.06, 0.26, L, 0.04, paint(P.white), 0, 0.08 + 0.13, mid, g);
    slab(Wd, 0.2, L - 0.04, 0.06, [cream, cream], 0, 0.34, mid, g);
    const mt = 0.54;
    const duvet = add(pillowGeo(Wd + 0.08, L * 0.66, 0.12), mat(0xffffff, melodyBedTex), 0, mt + 0.045, z0 + L - L * 0.33 - 0.01, g);
    for (const x of [-0.38, 0.38]) {
      const pg = pickable(group(x, mt + 0.07, z0 + 0.3, 0, g), 'pillow');
      const p = add(pillowGeo(0.66, 0.42, 0.16), mat(0xffffff, dotsTex('#ffffff', '#f7b9c8', 2)), 0, 0, 0, pg);
      p.rotation.x = 0.12;
      fluff([p], { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [0.66, 0.42], parent: pg });
    }
    fluff([duvet], { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [Wd, L * 0.66] });
    soft(Wd + 0.14, 0.03, 0.42, 0.012, mat(0xffffff, knitTex('#fbd3df', '#fde6ee', '#f2b3c6', 6, 2)), 0, mt + 0.115, z0 + L - 0.3, g);   // knit throw across the foot
    kittyToy(0.05, mt + 0.02, z0 + 0.62, 0, 1.0, g);
  }
  // 3: the bedside table and its lamp
  drawers(0.45, 0.55, 0.4, 2, 1, 0.24, 8.85, Math.PI / 2, paint(P.white), paint(P.pink));
  tableLamp(0.24, 0.55, 8.85, 1.0, 'bedside lamp');
  // 4: the floor lamp, its cable running to a socket on the wall
  {
    const lx = 4.5, lz = 7.92, g = group(lx, 0, lz);
    cyl(0.13, 0.15, 0.025, paint(P.white), 0, 0.012, 0, g);
    cyl(0.015, 0.015, 1.4, gold, 0, 0.72, 0, g);
    const floorShade = shadeMat(0xf7b6c8), floorBulb = bulbMat();
    add(new THREE.CylinderGeometry(0.17, 0.22, 0.28, 48, 1, true), floorShade, 0, 1.5, 0, g);
    ball(0.04, floorBulb, 0, 1.44, 0, g);
    const fl = lamp(lx, 1.42, lz, { hit: [0.24, 1.66], shades: [floorShade], bulb: floorBulb, power: 1.4 });
    fl.switch = switchable(g, 'floor lamp', k => setLamp(fl, k > 0.5), LIGHT);
    const wallX = XB - T / 2;
    flat(0.08, 0.08, paint(P.white), 0, 0, 0, group(wallX - 0.003, 0.3, lz + 0.18, -Math.PI / 2));
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx + 0.1, 0.006, lz), new THREE.Vector3(wallX - 0.08, 0.006, lz + 0.1),
      new THREE.Vector3(wallX - 0.015, 0.12, lz + 0.16), new THREE.Vector3(wallX - 0.015, 0.28, lz + 0.18),
    ]);
    add(new THREE.TubeGeometry(path, 40, 0.004, 6), paint(P.white), 0, 0, 0);
  }
  // 6: the desk with the laptop, against the bathroom wall
  {
    const g = group(XB - T / 2 - 0.28, 0, 8.75, -Math.PI / 2), top = 0.74;
    soft(1.1, 0.035, 0.55, 0.012, paint(P.white), 0, top, 0, g);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.02, 0.016, top - 0.02, paint(P.pink), sx * 0.5, (top - 0.02) / 2, sz * 0.22, g);
    soft(0.5, 0.11, 0.48, 0.01, paint(P.white), 0.25, top - 0.08, 0, g);
    soft(0.46, 0.08, 0.02, 0.006, paint(P.pink), 0.25, top - 0.08, 0.245, g);
    ball(0.014, gold, 0.25, top - 0.08, 0.26, g);
    const s = top + 0.018, lap = pickable(group(-0.05, s, 0.04, 0, g), 'laptop'), alu = mat(0xf2c9d4, null, { metalness: 0.6, roughness: 0.35 });
    soft(0.34, 0.016, 0.24, 0.006, alu, 0, 0.008, 0, lap);
    box(0.3, 0.002, 0.11, mat(0x3a3036, null, { roughness: 0.5 }), 0, 0.017, -0.04, lap);
    const lid = group(0, 0.016, -0.12, 0, lap);
    lid.rotation.x = -0.28;
    soft(0.34, 0.23, 0.012, 0.006, alu, 0, 0.115, 0, lid);
    flat(0.31, 0.2, mat(0x1b1d2a, null, { roughness: 0.15, emissive: 0x2a2f55, emissiveIntensity: 0.25 }), 0, 0.115, 0.0065, lid);
    add(new THREE.ShapeGeometry(heartShape(0.06), 16), paint(0xffffff), 0, 0.12, -0.0065, lid).rotation.y = Math.PI;
    const cup = pickable(group(0.38, s, -0.12, 0, g), 'pencil cup');
    cyl(0.04, 0.036, 0.1, paint(P.pink), 0, 0.05, 0, cup);
    [[0xffffff, 0.012, 0.012, 0.15], [0xfbe7a6, -0.012, 0.01, -0.1], [0xf7a8bd, 0.016, -0.006, 0.2]].forEach(([c, x, z, lean]) => {
      cyl(0.004, 0.004, 0.17, paint(c), x, 0.11, z, cup).rotation.set(lean, 0, -lean * 0.6);
    });
    pickable(chair(XB - T / 2 - 0.85, 8.75, Math.PI / 2, P.white), 'chair');
  }
  {
    // a fluffy round rug by the bed, a print, and a plant by door 5
    const rug = add(new THREE.CircleGeometry(0.85, 48), mat(0xffffff, dotsTex('#fbd3df', '#ffffff', 3)), 2.9, 0.012, 7.7);
    rug.rotation.x = -Math.PI / 2;
    rug.castShadow = false;
    fluff([rug], { length: 0.012, layers: 8, strand: 0.004, curl: 0.4, shade: 0.75, uvSize: [1.7, 1.7] });
    picture(melodyPosterTex, 0.5, 0.67, 0.035, paint(P.pink), group(2.0, 1.6, ZM + 0.006));
    pickable(potPlant(0.4, 0, ZN - 0.38, 0.19, 0.34, mat(0xffffff, dotsTex('#ffffff', '#f4a6ba', 4, 2)), 15, 0.6, 0.22), 'plant');
  }

  // ---------- the big bathroom ----------
  // pink-and-white tiles to shoulder height round the vanity and the toilet room; full height in the shower
  {
    const wallTile = (len, x, z, rotY, th = 1.25) => {
      const m = add(new THREE.PlaneGeometry(len, th), mat(0xffffff, tileTex(len / 0.6, th / 0.6), { roughness: 0.2 }), x, th / 2, z);
      m.rotation.y = rotY;
      m.castShadow = false;
    };
    const fz = ZM + T / 2 + 0.004, fx = XB + T / 2 + 0.004, nz = ZN - T / 2 - 0.004;
    wallTile(7.56 - (XB + T / 2), (XB + T / 2 + 7.56) / 2, fz, 0);
    wallTile(EN_SUITE[0] - 0.07 - (ZM + T / 2), fx, (ZM + T / 2 + EN_SUITE[0] - 0.07) / 2, Math.PI / 2);
    wallTile(nz - EN_SUITE[1] - 0.07, fx, (EN_SUITE[1] + 0.07 + nz) / 2, Math.PI / 2);
    wallTile(6.46 - (XB + T / 2), (XB + T / 2 + 6.46) / 2, nz, Math.PI);
    wallTile(ZN - T / 2 - 8.3, 6.456, (8.3 + ZN - T / 2) / 2, -Math.PI / 2);
    wallTile(7.56 - 6.54, (6.54 + 7.56) / 2, nz, Math.PI, 2.1);
    wallTile(ZN - T / 2 - 8.3, 6.544, (8.3 + ZN - T / 2) / 2, Math.PI / 2, 2.1);
  }
  // 14: the vanity along the south wall: the basin, a floss box on its left, toothbrushes on its right
  {
    const x0 = 5.32, x1 = 7.48, L = x1 - x0, dep = 0.55, top = 0.86, wallZ = ZM + T / 2;
    const g = group((x0 + x1) / 2, 0, wallZ + dep / 2);
    box(L - 0.04, 0.08, dep - 0.06, paint(0xe9e2da), 0, 0.04, -0.03, g);
    soft(L, top - 0.12, dep - 0.02, 0.02, paint(P.pink), 0, 0.08 + (top - 0.12) / 2, -0.01, g);
    for (let i = 0; i < 3; i++) {
      const dx = (i + 0.5) * L / 3 - L / 2;
      soft(L / 3 - 0.03, top - 0.18, 0.02, 0.01, paint(P.white), dx, 0.08 + (top - 0.12) / 2, dep / 2 - 0.005, g);
      ball(0.017, gold, dx, top - 0.2, dep / 2 + 0.02, g);
    }
    soft(L + 0.02, 0.04, dep + 0.02, 0.012, mat(0xffffff, null, { roughness: 0.15 }), 0, top - 0.02, 0, g);
    add(turn([[0, 0], [0.1, 0], [0.18, 0.04], [0.21, 0.12], [0.2, 0.13], [0.17, 0.07], [0.09, 0.02], [0, 0.02]], 48), porcelain, 0, top, 0.03, g);
    const tap = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, top, -0.2), new THREE.Vector3(0, top + 0.3, -0.2), new THREE.Vector3(0, top + 0.34, -0.14), new THREE.Vector3(0, top + 0.28, -0.07),
    ]);
    add(new THREE.TubeGeometry(tap, 30, 0.012, 10), gold, 0, 0, 0, g);
    const floss = pickable(group(-0.55, top, 0.02, 0, g), 'floss box');
    soft(0.08, 0.035, 0.06, 0.012, paint(0xbfe6d6), 0, 0.0175, 0, floss);
    soft(0.082, 0.012, 0.062, 0.005, paint(P.white), 0, 0.04, 0, floss);
    const cup = pickable(group(0.55, top, 0.0, 0, g), 'toothbrush cup');
    add(turn([[0, 0], [0.035, 0], [0.04, 0.1], [0.036, 0.1], [0.031, 0.006], [0, 0.006]], 32), paint(0xf7a8c4), 0, 0, 0, cup);
    [[0xffffff, 0.2], [0xbfe6d6, -0.25]].forEach(([c, lean], i) => {
      const b = group((i - 0.5) * 0.02, 0.02, 0, 0, cup);
      b.rotation.z = lean;
      cyl(0.006, 0.005, 0.17, paint(c), 0, 0.085, 0, b);
      box(0.012, 0.025, 0.016, paint(0xffffff), 0, 0.18, 0.006, b);
    });
    // the mirror above: a rounded panel, framed in gold
    const mg = group(0, 1.6, -dep / 2 + 0.004, 0, g), mirrorMat = mat(0xdfe6ee, null, { metalness: 1, roughness: 0.04 });
    const rr = (wd, h, r) => {
      const s = new THREE.Shape(), a = -wd / 2, b = -h / 2;
      s.moveTo(a + r, b); s.lineTo(a + wd - r, b); s.quadraticCurveTo(a + wd, b, a + wd, b + r);
      s.lineTo(a + wd, b + h - r); s.quadraticCurveTo(a + wd, b + h, a + wd - r, b + h);
      s.lineTo(a + r, b + h); s.quadraticCurveTo(a, b + h, a, b + h - r); s.lineTo(a, b + r); s.quadraticCurveTo(a, b, a + r, b);
      return s;
    };
    const oval = (rx, ry) => { const s = new THREE.Shape(); s.absellipse(0, 0, rx, ry, 0, Math.PI * 2); return s; };
    add(new THREE.ShapeGeometry(rr(0.86, 0.72, 0.2), 16), gold, 0, 0, 0, mg);
    add(new THREE.ShapeGeometry(rr(0.8, 0.66, 0.17), 16), mirrorMat, 0, 0, 0.003, mg);
    void oval;
    // a pair of wall lights either side of the mirror: the bathroom has no window, so these are its clickable lamp
    const sconceShade = shadeMat(0xffffff, dotsTex('#ffffff', '#fbd3df', 3, 1)), sconceBulb = bulbMat(), sconces = group(0, 0, 0, 0, g);
    for (const s of [-1, 1]) {
      const sc = group(s * 0.62, 1.62, -dep / 2 + 0.004, 0, sconces);
      cyl(0.04, 0.04, 0.012, gold, 0, 0, 0.006, sc).rotation.x = Math.PI / 2;
      cyl(0.008, 0.008, 0.1, gold, 0, 0, 0.06, sc).rotation.x = Math.PI / 2;
      add(new THREE.CylinderGeometry(0.06, 0.085, 0.14, 32, 1, true), sconceShade, 0, 0.03, 0.11, sc);
      ball(0.025, sconceBulb, 0, 0.0, 0.11, sc);
    }
    const bl = lamp((x0 + x1) / 2, 1.62, wallZ + 0.36, { hit: [0.3, 2.0], shades: [sconceShade], bulb: sconceBulb, power: 1.3, distance: 4.5 });
    bl.switch = switchable(sconces, 'bathroom lights', k => setLamp(bl, k > 0.5), { ...LIGHT, reach: 0.9 });
  }
  // 15: the toilet room. A small basin on the wall with its tap on the wall side, the toilet
  // against the north wall facing south, and the paper holder with a roll on the side wall.
  {
    const g = group(XB + T / 2, 0, 8.65, Math.PI / 2);
    soft(0.46, 0.16, 0.36, 0.06, porcelain, 0, 0.78, 0.18, g);
    slab(0.36, 0.01, 0.24, 0.08, [mat(0xe9eef2, null, { roughness: 0.1 }), porcelain], 0, 0.855, 0.2, g);
    cyl(0.012, 0.014, 0.12, gold, 0, 0.92, 0.04, g);
    cyl(0.009, 0.009, 0.08, gold, 0, 0.97, 0.08, g).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) ball(0.018, gold, s * 0.07, 0.9, 0.04, g);
    const mirror = group(0, 1.5, 0.006, 0, g);
    add(new THREE.TorusGeometry(0.22, 0.02, 12, 56), gold, 0, 0, 0.015, mirror);
    flat(0.4, 0.4, mat(0xdfe6ee, null, { metalness: 1, roughness: 0.04 }), 0, 0, 0.004, mirror).geometry = new THREE.CircleGeometry(0.215, 56);
  }
  {
    const g = group(5.76, 0, ZN - T / 2 - 0.36, Math.PI);
    add(turn([[0.11, 0], [0.13, 0.02], [0.12, 0.2], [0.17, 0.36], [0.19, 0.4], [0, 0.4]], 40), porcelain, 0, 0, 0.04, g).scale.z = 1.3;
    const seat = add(new THREE.TorusGeometry(0.15, 0.03, 12, 40), paint(P.pink), 0, 0.42, 0.06, g);
    seat.rotation.x = Math.PI / 2; seat.scale.y = 1.25;
    soft(0.4, 0.36, 0.16, 0.05, porcelain, 0, 0.62, -0.24, g);
    ball(0.022, gold, 0.1, 0.81, -0.24, g);
    const holder = group(6.5 - 0.04, 0.7, 9.25, -Math.PI / 2);
    soft(0.16, 0.05, 0.01, 0.004, gold, 0, 0, 0.005, holder);
    for (const s of [-1, 1]) cyl(0.006, 0.006, 0.07, gold, s * 0.07, 0, 0.04, holder).rotation.x = Math.PI / 2;
    cyl(0.004, 0.004, 0.15, gold, 0, -0.01, 0.07, holder).rotation.z = Math.PI / 2;
    const roll = add(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 32), mat(0xffffff, null, { roughness: 1 }), 0, -0.02, 0.075, holder);
    roll.rotation.z = Math.PI / 2;
    flat(0.1, 0.12, mat(0xffffff, null, { roughness: 1, side: THREE.DoubleSide }), 0.0, -0.13, 0.13, holder);   // the end hanging down
  }
  // the shower, in the space between the toilet room and the closets: a tray, tinted
  // glass with a frosted band, gold frames, a hinged door, and a rain head
  {
    const x0 = 6.56, x1 = 7.54, z0 = 8.97, z1 = ZN - T / 2;
    slab(x1 - x0, 0.06, z1 - z0, 0.04, [porcelain, porcelain], (x0 + x1) / 2, 0, (z0 + z1) / 2);
    cyl(0.03, 0.03, 0.004, chrome, (x0 + x1) / 2, 0.062, (z0 + z1) / 2);
    const glassTint = new THREE.MeshPhysicalMaterial({ color: 0xf3d6e0, roughness: 0.08, transparent: true, opacity: 0.34, envMapIntensity: 2.5, side: THREE.DoubleSide, depthWrite: false });
    const frost = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const gh = 1.95, gy = 0.06 + gh / 2;
    const glassPanel = (wd, cx, cz, rotY, parent) => {
      const g = group(cx, gy, cz, rotY, parent);
      for (const [geo, m, y] of [[new THREE.PlaneGeometry(wd, gh), glassTint, 0], [new THREE.PlaneGeometry(wd - 0.03, 0.3), frost, 0.08]]) {
        const pane = add(geo, m, 0, y, 0, g);
        pane.castShadow = false;
        hideFromAO.push(pane);
      }
      for (const sgn of [-1, 1]) {
        soft(0.022, gh, 0.022, 0.006, gold, sgn * wd / 2, 0, 0, g);
        soft(wd, 0.022, 0.022, 0.006, gold, 0, sgn * gh / 2, 0, g);
      }
      return g;
    };
    const fixed = 0.3, doorW = x1 - x0 - fixed;
    glassPanel(fixed, x0 + fixed / 2, z0, 0);
    glassPanel(9.2 - z0, x1, (z0 + 9.2) / 2, Math.PI / 2);
    const hinge = group(x0 + fixed, 0, z0, 0.4);
    glassPanel(doorW, doorW / 2, 0, 0, hinge);
    for (const sgn of [-1, 1]) soft(0.018, 0.32, 0.018, 0.006, gold, doorW - 0.07, gy, sgn * 0.035, hinge);
    const cx = (x0 + x1) / 2;
    cyl(0.012, 0.012, 2.0, chrome, cx, 1.0, z1 - 0.04);
    cyl(0.12, 0.12, 0.02, chrome, cx, 2.05, z1 - 0.2);
    cyl(0.01, 0.01, 0.16, chrome, cx, 2.05, z1 - 0.11).rotation.x = Math.PI / 2;
    soft(0.28, 0.02, 0.1, 0.006, chrome, cx, 1.1, z1 - 0.05);
    [[0xf7a8c4, 0.16], [0xffffff, 0.13], [0xfbe7a6, 0.18]].forEach(([c, h], i) => soft(0.06, h, 0.05, 0.02, paint(c), 0, h / 2, 0, pickable(group(cx - 0.09 + i * 0.08, 1.11, z1 - 0.05), 'shampoo', { reach: 0.6 })));
  }
  // 13 and 12: the two walk-in closets along the west wall, each a rail of clothes and a mirror
  {
    const rail = (x0, x1, z) => {
      const r = cyl(0.012, 0.012, x1 - x0, gold, (x0 + x1) / 2, 1.8, z);
      r.rotation.z = Math.PI / 2;
      let x = x0 + 0.08, i = 0;
      while (x < x1 - 0.06) {
        garment(garmentColors[i % garmentColors.length], 0.7 + rand() * 0.35, 0.44, x, 1.795, z, root);
        x += 0.065 + rand() * 0.035; i++;
      }
    };
    rail(7.68, XE - 0.06, 7.72);
    rail(7.68, XE - 0.06, ZN - T / 2 - 0.26);
    const mirrorMat = mat(0xdfe6ee, null, { metalness: 1, roughness: 0.04 });
    // 13's mirror is a diamond, as drawn
    const dm = group(XE - 0.004, 1.3, 6.75, -Math.PI / 2);
    const diamond = r => { const s = new THREE.Shape(); s.moveTo(0, r * 1.2); s.lineTo(r, 0); s.lineTo(0, -r * 1.2); s.lineTo(-r, 0); s.closePath(); return s; };
    add(new THREE.ShapeGeometry(diamond(0.46)), gold, 0, 0, 0, dm);
    add(new THREE.ShapeGeometry(diamond(0.42)), mirrorMat, 0, 0, 0.003, dm);
    // 12's mirror is a tall rectangle
    const rm = group(XE - 0.004, 1.0, 8.6, -Math.PI / 2);
    flat(0.62, 1.62, gold, 0, 0, 0, rm);
    flat(0.56, 1.56, mirrorMat, 0, 0, 0.003, rm);
    // a fluffy pouf in the first closet, to sit and put shoes on
    const pg = pickable(group(8.55, 0.19, 6.85), 'pouf');
    const pouf = add(new THREE.CylinderGeometry(0.24, 0.24, 0.38, 40), velvet(0xf7b6c8), 0, 0, 0, pg);
    fluff([pouf], { length: 0.012, layers: 8, strand: 0.004, curl: 0.4, shade: 0.75, parent: pg });
  }

  // ---------- the little hall between door 5 and the kids' room ----------
  soft(0.8, 0.012, 1.0, 0.004, mat(0xffffff, dotsTex('#f9c6d4', '#ffffff', 2, 3)), (XH2 + XB) / 2, 0.006, (ZN + ZH2) / 2).castShadow = false;
  {
    const hooks = group(XH2 + 0.004, 1.6, (ZN + ZH2) / 2, Math.PI / 2);
    soft(0.6, 0.08, 0.02, 0.01, paint(P.white), 0, 0, 0.01, hooks);
    for (const x of [-0.2, 0, 0.2]) ball(0.022, gold, x, -0.01, 0.045, hooks);
    soft(0.26, 0.3, 0.1, 0.05, paint(0xf7a8c4), 0, 0, 0, pickable(group(-0.2, -0.2, 0.08, 0, hooks), 'backpack'));     // a little backpack
  }

  // ---------- the kids' room ----------
  // 10: the table against the south wall, with a desk lamp, crayons and a sketchbook; a kitty print above
  {
    const wallZ = ZN + T / 2, top = 0.62, g = group(6.7, 0, wallZ + 0.28);
    soft(1.3, 0.035, 0.52, 0.012, paint(P.white), 0, top, 0, g);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(0.022, 0.018, top - 0.02, paint(P.pink), sx * 0.6, (top - 0.02) / 2, sz * 0.2, g);
    const s = top + 0.018;
    soft(0.3, 0.012, 0.22, 0.004, paint(0xffffff), 0, 0, 0, pickable(group(-0.15, s + 0.006, 0.08, 0.15, g), 'sketchbook'));
    const cup = pickable(group(0.15, s, -0.1, 0, g), 'crayons');
    cyl(0.04, 0.036, 0.09, paint(0xbfe6d6), 0, 0.045, 0, cup);
    [[0xf47aa0, 0.01, 0.01, 0.12], [0xfbe7a6, -0.012, 0.008, -0.14], [0xc6e2f5, 0.0, -0.014, 0.05], [0xd9c8f0, 0.016, -0.006, 0.2]].forEach(([c, x, z, lean]) => {
      cyl(0.005, 0.005, 0.13, paint(c), x, 0.09, z, cup).rotation.set(lean, 0, -lean * 0.6);
    });
    // the desk lamp: base, two arms and a pink cone, in the room's clickable lamps
    const lampMat = paint(0xf7a8bd), dl = group(0.45, s, -0.08, 0, g);
    cyl(0.06, 0.07, 0.02, lampMat, 0, 0.01, 0, dl);
    cyl(0.009, 0.009, 0.3, lampMat, -0.05, 0.16, 0, dl).rotation.z = 0.35;
    cyl(0.009, 0.009, 0.26, lampMat, -0.17, 0.33, 0, dl).rotation.z = -1.0;
    ball(0.016, gold, -0.1, 0.3, 0, dl);
    const deskShade = shadeMat(0xf7a8bd), deskBulb = bulbMat();
    add(turn([[0.07, 0], [0.065, 0.02], [0.03, 0.08], [0.016, 0.09]], 32), deskShade, -0.29, 0.36, 0, dl).rotation.z = 2.2;
    ball(0.022, deskBulb, -0.27, 0.33, 0, dl);
    dl.updateWorldMatrix(true, false);
    const glowAt = root.worldToLocal(dl.localToWorld(new THREE.Vector3(-0.27, 0.3, 0)));
    const dlamp = lamp(glowAt.x, glowAt.y, glowAt.z, { hit: [0.2, s + 0.5], shades: [deskShade], bulb: deskBulb, power: 0.6, distance: 3 });
    dlamp.switch = switchable(dl, 'desk lamp', k => setLamp(dlamp, k > 0.5), LIGHT);
    pickable(chair(6.7, wallZ + 0.85, Math.PI, P.pink, 0.8), 'chair');
    picture(melodyPosterTex, 0.6, 0.8, 0.04, paint(P.white), group(6.7, 1.6, wallZ + 0.006));
  }
  // 9: the bunk bed against the west wall, pillows at the south end, ladder at the north end
  {
    const bw = 1.0, bl = 2.05, g = group(XE - 0.56, 0, ZN + T / 2 + 1.12), frame = paint(P.white), accent = paint(P.pink);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) soft(0.07, 1.9, 0.07, 0.015, frame, sx * (bw / 2 + 0.02), 0.95, sz * (bl / 2 + 0.02), g);
    const bedding = [], pillows = [];
    for (const [y0, k] of [[0.28, 0.75], [1.32, 1.0]]) {
      for (const sz of [-1, 1]) soft(bw + 0.04, 0.12, 0.05, 0.012, frame, 0, y0, sz * (bl / 2 + 0.02), g);
      for (const sx of [-1, 1]) soft(0.05, 0.12, bl, 0.012, frame, sx * (bw / 2 + 0.02), y0, 0, g);
      box(bw, 0.025, bl, oak, 0, y0 + 0.02, 0, g);
      slab(bw - 0.04, 0.15, bl - 0.04, 0.05, [cream, cream], 0, y0 + 0.035, 0, g);
      const mt = y0 + 0.185;
      bedding.push(add(pillowGeo(bw + 0.02, bl * 0.66, 0.11), mat(0xffffff, melodyBedTex), 0, mt + 0.04, bl / 2 - bl * 0.33 - 0.02, g));
      const pg = pickable(group(0, mt + 0.06, -bl / 2 + 0.26, 0, g), 'pillow');
      pillows.push([add(pillowGeo(0.6, 0.36, 0.14), mat(0xffffff, dotsTex('#ffffff', '#f7b9c8', 2)), 0, 0, 0, pg), pg]);
      kittyToy(-0.12, mt + 0.02, -bl / 2 + 0.58, -Math.PI / 2 + 0.3, k, g);
      for (const sz of [-1, 1]) soft(bw, 0.42, 0.03, 0.012, accent, 0, y0 + 0.3, sz * (bl / 2 + 0.02), g);   // pink end boards
    }
    fluff(bedding, { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [bw, bl * 0.66] });
    for (const [p, pg] of pillows) fluff([p], { length: 0.006, layers: 6, strand: 0.0018, shade: 0.85, uvSize: [0.6, 0.36], parent: pg });
    // guard rails round the top bunk, open on the east side at the ladder
    const railY = 1.72, ex = -(bw / 2 + 0.02);
    soft(0.04, 0.05, bl, 0.01, frame, -ex, railY, 0, g);
    soft(0.04, 0.05, bl - 0.55, 0.01, frame, ex, railY, -0.275, g);
    for (let z = -bl / 2 + 0.3; z < bl / 2 - 0.6; z += 0.3) soft(0.03, railY - 1.38, 0.03, 0.008, frame, ex, (railY + 1.38) / 2, z, g);
    const lz0 = bl / 2 - 0.5, lz1 = bl / 2 - 0.08, lx = ex - 0.06;
    for (const z of [lz0, lz1]) soft(0.05, railY, 0.05, 0.01, frame, lx, railY / 2, z, g);
    for (let y = 0.3; y < 1.5; y += 0.3) soft(0.07, 0.04, lz1 - lz0, 0.01, accent, lx, y, (lz0 + lz1) / 2, g);
  }
  // 7 and 8: two wardrobes side by side on the north wall
  wardrobe(0.8, 1.75, 0.52, 7.25, ZK - 0.28, Math.PI, paint(P.white), paint(P.pink));
  wardrobe(0.8, 1.75, 0.52, 8.1, ZK - 0.28, Math.PI, paint(P.white), paint(0xfbd3df));
  {
    // a round kitty rug in the middle of the room
    const rug = add(new THREE.CircleGeometry(0.8, 64), mat(0xffffff, melodyRoundTex, { roughness: 1 }), 6.9, 0.012, 12.15);
    rug.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    rug.castShadow = false;
    fluff([rug], { length: 0.01, layers: 8, strand: 0.0035, curl: 0.3, shade: 0.8, uvSize: [1.6, 1.6] });
  }



  // ---------- the magic house: a wizard-castle theme for Everly's home ----------
  // On by default (M or the "Magic house" button turns it off and on). The walls become
  // castle stone and the floors dark old wood; the ceilings turn into a night sky full of
  // stars; candles float in every room; pennants hang on the walls; there is a tall case
  // of spell books, a bubbling cauldron, a broomstick, an owl on its perch, potions on the
  // kitchen counter, a wand on the dining table and an open spell book floating over the
  // coffee table. (A magical theme of our own, not any particular story's.)
  const magic = { on: false };
  let magicTick = () => {};
  {
    const mg = group(0, 0, 0), stat = group(0, 0, 0, 0, mg);
    live.add(mg);
    const stoneWallTex = tex(512, 512, (g, s2) => {                 // dressed stone blocks; one tile = 1.6 m
      g.fillStyle = '#8a8074'; g.fillRect(0, 0, s2, s2);
      const rows = 8, cols = 4, bh = s2 / rows, bw = s2 / cols;
      for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
        const x = (c + (r % 2) * 0.5) * bw;
        g.fillStyle = `hsl(${30 + rand() * 12}, ${12 + rand() * 10}%, ${70 + rand() * 13}%)`;     // warm, pale sandstone
        g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
      }
      for (let i = 0; i < 3500; i++) { g.fillStyle = rand() < 0.5 ? 'rgba(30,25,20,0.12)' : 'rgba(255,245,225,0.1)'; g.fillRect(rand() * s2, rand() * s2, 2, 2); }
    }, 0.625, 0.625);
    const nightTex = tex(1024, 1024, (g, s2) => {                    // a night sky for the ceilings; one tile = 4 m
      const bg = g.createRadialGradient(s2 / 2, s2 / 2, 0, s2 / 2, s2 / 2, s2 * 0.75);
      bg.addColorStop(0, '#6a7cc8'); bg.addColorStop(1, '#3d4a96');
      g.fillStyle = bg; g.fillRect(0, 0, s2, s2);
      for (let i = 0; i < 8; i++) { const x = rand() * s2, y = rand() * s2, cl = g.createRadialGradient(x, y, 0, x, y, 120); cl.addColorStop(0, 'rgba(120,110,190,0.25)'); cl.addColorStop(1, 'rgba(120,110,190,0)'); g.fillStyle = cl; g.fillRect(0, 0, s2, s2); }
      for (let i = 0; i < 420; i++) { const r = rand() < 0.9 ? 1 + rand() * 1.5 : 3 + rand() * 2; g.fillStyle = rand() < 0.8 ? '#fff8e0' : '#cfe0ff'; g.beginPath(); g.arc(rand() * s2, rand() * s2, r, 0, Math.PI * 2); g.fill(); }
    }, 0.25, 0.25);
    ceiling.material = ceiling.material.clone();                   // (Natalie's house shares the plain one)
    const ceilMat = ceiling.material, keep = { wallMap: wallMat.map, wallBump: wallMat.bumpMap, innerMap: inner.map, skinMap: houseSkinMat.map };
    const keepX = new Map();                                       // Natalie's materials as they were
    for (const list of Object.values(magicExtras)) for (const m of list) keepX.set(m, { map: m.map, bump: m.bumpMap, bs: m.bumpScale, color: m.color.clone(), em: m.emissiveMap, emI: m.emissiveIntensity, emC: m.emissive ? m.emissive.clone() : null });

    cur = stat;
    const darkWood = mat(0x4a2e1e, null, { roughness: 0.7 }), brass2 = gold;
    // pennants: four colourways, each with a golden emblem (sun, moon, star, comet)
    const pennant = (bg, trimC, emblem, x, z, rotY, name = '') => {
      const t = tex(256, 512, (g) => {
        g.clearRect(0, 0, 256, 512);
        g.beginPath(); g.moveTo(16, 0); g.lineTo(240, 0); g.lineTo(240, 420); g.lineTo(128, 500); g.lineTo(16, 420); g.closePath();
        g.fillStyle = bg; g.fill(); g.lineWidth = 12; g.strokeStyle = trimC; g.stroke();
        g.fillStyle = trimC; g.strokeStyle = trimC; g.lineWidth = 8;
        const cx2 = 128, cy2 = 220;
        if (emblem === 'sun') { g.beginPath(); g.arc(cx2, cy2, 36, 0, Math.PI * 2); g.fill(); for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.beginPath(); g.moveTo(cx2 + Math.cos(a) * 46, cy2 + Math.sin(a) * 46); g.lineTo(cx2 + Math.cos(a) * 70, cy2 + Math.sin(a) * 70); g.stroke(); } }
        if (emblem === 'moon') { g.beginPath(); g.arc(cx2, cy2, 62, 0, Math.PI * 2); g.fill(); g.fillStyle = bg; g.beginPath(); g.arc(cx2 + 30, cy2 - 18, 56, 0, Math.PI * 2); g.fill(); }
        if (emblem === 'star') { g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 28 : 70; g.lineTo(cx2 + Math.cos(a) * r, cy2 + Math.sin(a) * r); } g.closePath(); g.fill(); }
        if (emblem === 'comet') { g.beginPath(); g.arc(cx2 + 30, cy2 - 30, 26, 0, Math.PI * 2); g.fill(); for (const o of [-14, 0, 14]) { g.beginPath(); g.moveTo(cx2 + 20 + o * 0.4, cy2 - 20 + o); g.lineTo(cx2 - 60 + o * 0.6, cy2 + 60 + o * 0.3); g.stroke(); } }
        for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(16, 380 + k * 14); g.lineTo(240, 380 + k * 14); g.lineWidth = 4; g.stroke(); }
        if (name) { g.font = 'bold 34px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 330); }
      });
      const pg = group(x, 0, z, rotY);
      const flag = add(new THREE.PlaneGeometry(0.5, 1.0), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.5, roughness: 0.9, side: THREE.DoubleSide }), 0, 1.85, 0.03, pg);
      flag.castShadow = false;
      cyl(0.012, 0.012, 0.62, brass2, 0, 2.36, 0.04, pg).rotation.z = Math.PI / 2;
      for (const sx of [-1, 1]) ball(0.022, brass2, sx * 0.31, 2.36, 0.04, pg);
    };
    // the four houses of the magic house (our own): Sunfire, Moonvale, Starling and Cometfield
    pennant('#8e1b22', '#e8b84a', 'sun', 0.9, 0.012, 0, 'Sunfire');
    pennant('#1d5a3a', '#cfd6dc', 'moon', 3.95, 0.012, 0, 'Moonvale');
    pennant('#1d2f6e', '#c98f4a', 'star', 6.3, ZM - T / 2 - 0.012, Math.PI, 'Starling');
    pennant('#d8a520', '#1e1a16', 'comet', 8.6, ZM - T / 2 - 0.012, Math.PI, 'Cometfield');
    pennant('#1d2f6e', '#c98f4a', 'star', 10.1, NAT.z1 - 0.012, Math.PI, 'Starling');     // and two in Natalie's living room
    pennant('#d8a520', '#1e1a16', 'comet', 11.6, NAT.z1 - 0.012, Math.PI, 'Cometfield');
    // a tall case of spell books against the living room's north wall
    {
      const x0 = 0.25, x1 = 1.55, d = 0.32, h = 2.0, z = ZL - d / 2 - 0.01;
      for (const x of [x0 + 0.02, x1 - 0.02]) box(0.04, h, d, darkWood, x, h / 2, z);
      box(x1 - x0, 0.04, d, darkWood, (x0 + x1) / 2, h - 0.02, z);
      box(x1 - x0, 0.02, 0.01, darkWood, (x0 + x1) / 2, h / 2, ZL - 0.012);
      flat(x1 - x0, h, darkWood, (x0 + x1) / 2, h / 2, ZL - 0.012, cur).rotation.y = Math.PI;
      const bookC = [0x6e1d24, 0x1d4a34, 0x22306a, 0x5a3a20, 0x6b4a8a, 0x8a6a2a, 0x3a2a1a, 0x7a2a4a];
      for (let sh = 0; sh < 5; sh++) {
        const y = 0.08 + sh * 0.38;
        box(x1 - x0 - 0.06, 0.03, d - 0.02, darkWood, (x0 + x1) / 2, y, z);
        let x = x0 + 0.06;
        while (x < x1 - 0.1) {
          const t = 0.03 + rand() * 0.035, bh = 0.2 + rand() * 0.11, lean = rand() < 0.08 ? 0.25 : 0;
          const b = box(t, bh, d - 0.08, mat(bookC[(rand() * bookC.length) | 0], null, { roughness: 0.75 }), x + t / 2, y + 0.015 + bh / 2, z + 0.02);
          b.rotation.z = lean;
          if (rand() < 0.5) box(t + 0.002, 0.01, d - 0.07, brass2, x + t / 2, y + 0.015 + bh * 0.8, z + 0.02);
          x += t + 0.004 + lean * 0.1;
        }
      }
      // a crystal ball on top
      cyl(0.05, 0.06, 0.04, brass2, 1.2, h + 0.02, z);
      ball(0.07, new THREE.MeshPhysicalMaterial({ color: 0xd8e6ff, transmission: 0.6, roughness: 0.05, emissive: 0x7088ff, emissiveIntensity: 0.4 }), 1.2, h + 0.11, z);
    }
    // potions on the kitchen counter
    [[0xff5aa0, 5.2], [0x5ae07a, 5.38], [0x5aa8ff, 5.56], [0xb05aff, 5.74], [0xffc83a, 5.92]].forEach(([c, x], i) => {
      const hgt = 0.1 + (i % 3) * 0.03;
      add(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, roughness: 0.2, transparent: true, opacity: 0.85 }), x, 0.94, 0.14).scale.y = 1.1;
      cyl(0.016, 0.02, hgt * 0.6, new THREE.MeshStandardMaterial({ color: 0xdfeee8, roughness: 0.1, transparent: true, opacity: 0.6 }), x, 0.98 + hgt * 0.3, 0.14);
      cyl(0.017, 0.015, 0.025, mat(0x9b7357), x, 0.99 + hgt * 0.6, 0.14);
    });
    // a wand on the dining table
    cyl(0.006, 0.009, 0.32, mat(0x3a2418, null, { roughness: 0.5 }), 7.4, 0.766, 2.2).rotation.z = Math.PI / 2;
    cyl(0.011, 0.011, 0.05, brass2, 7.55, 0.766, 2.2).rotation.z = Math.PI / 2;
    // the cauldron, on three stubby legs, between the living room and the dining table
    const cauldron = { x: 5.75, z: 3.2 };
    {
      const cg = group(cauldron.x, 0, cauldron.z), iron2 = mat(0x1e1c22, null, { roughness: 0.45, metalness: 0.6 });
      add(turn([[0.0, 0.1], [0.18, 0.11], [0.27, 0.22], [0.28, 0.36], [0.24, 0.48], [0.25, 0.5], [0.27, 0.52], [0.23, 0.52]], 40), iron2, 0, 0, 0, cg);
      for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; cyl(0.025, 0.03, 0.12, iron2, Math.cos(a) * 0.15, 0.06, Math.sin(a) * 0.15, cg); }
      for (const s2 of [-1, 1]) add(new THREE.TorusGeometry(0.04, 0.008, 6, 16), iron2, s2 * 0.27, 0.46, 0, cg).rotation.y = Math.PI / 2;
    }
    // the broomstick, leaning against the hallway wall
    const broomG = group(XH + 0.13, 0.66, 4.65, 0, mg);
    {
      broomG.rotation.z = 0.12;
      cyl(0.016, 0.018, 1.3, mat(0x7a5232, null, { roughness: 0.6 }), 0, 0.05, 0, broomG);
      add(new THREE.ConeGeometry(0.11, 0.38, 24, 1, true), mat(0xd9b46a, null, { roughness: 0.95, side: THREE.DoubleSide }), 0, -0.48, 0, broomG).rotation.x = Math.PI;
      cyl(0.03, 0.03, 0.04, mat(0x7a2a2a), 0, -0.3, 0, broomG);
    }
    // the owl on its perch, in the bedroom by the north wall
    const owl = { x: 2.8, z: 9.55 };
    const owlHead = (() => {
      const og = group(owl.x, 0, owl.z, Math.PI);
      cyl(0.13, 0.15, 0.025, darkWood, 0, 0.012, 0, og);
      cyl(0.018, 0.018, 1.2, darkWood, 0, 0.6, 0, og);
      cyl(0.015, 0.015, 0.36, darkWood, 0, 1.2, 0, og).rotation.z = Math.PI / 2;
      const brown = mat(0x8a6a4a, null, { roughness: 0.9 }), cream2 = mat(0xf0e2c8, null, { roughness: 0.9 });
      ball(0.075, brown, 0, 1.3, 0, og, 1, 1.25, 0.95);
      ball(0.06, cream2, 0, 1.28, 0.03, og, 1, 1.15, 0.8);
      for (const s2 of [-1, 1]) { ball(0.035, brown, s2 * 0.065, 1.3, -0.01, og, 0.5, 1.4, 0.9); for (const t2 of [-1, 0, 1]) cyl(0.004, 0.004, 0.03, mat(0xf0a020), s2 * 0.025 + t2 * 0.01, 1.21, 0.035, og); }
      const hg = group(0, 1.42, 0, 0, og);
      ball(0.065, brown, 0, 0, 0, hg, 1.05, 0.95, 1);
      for (const s2 of [-1, 1]) {
        ball(0.026, cream2, s2 * 0.028, 0.005, 0.05, hg, 1, 1, 0.5);
        ball(0.016, mat(0xf2c030, null, { roughness: 0.3 }), s2 * 0.028, 0.006, 0.062, hg, 1, 1, 0.5);
        ball(0.008, mat(0x111111, null, { roughness: 0.2 }), s2 * 0.028, 0.006, 0.07, hg);
        add(new THREE.ConeGeometry(0.014, 0.04, 8), brown, s2 * 0.045, 0.06, 0.0, hg).rotation.z = -s2 * 0.4;
      }
      add(new THREE.ConeGeometry(0.009, 0.025, 8), mat(0xe0a030), 0, -0.02, 0.07, hg).rotation.x = Math.PI / 2 + 0.6;
      return hg;
    })();
    // a stone fireplace against the dining room's north wall, a painting of a moonlit castle over it
    const fire = { x: 7.45, z: ZM - T / 2 };
    {
      const fz = fire.z, stoneM = mat(0xb4a690, stoneWallTex, { roughness: 0.95 }), soot = mat(0x16110e, null, { roughness: 1 });
      box(1.5, 1.2, 0.1, stoneM, fire.x, 0.6, fz - 0.05);                         // the back
      for (const sx of [-1, 1]) box(0.26, 1.1, 0.46, stoneM, fire.x + sx * 0.62, 0.55, fz - 0.23);   // the jambs
      box(1.72, 0.12, 0.56, stoneM, fire.x, 1.16, fz - 0.27);                       // the mantel shelf
      box(1.0, 0.22, 0.46, stoneM, fire.x, 1.0, fz - 0.23);                         // the lintel
      box(1.6, 0.06, 0.66, stoneM, fire.x, 0.03, fz - 0.33);                        // the hearth
      box(0.98, 0.9, 0.04, soot, fire.x, 0.45, fz - 0.11);                          // the sooty firebox
      box(1.25, 1.4, 0.32, stoneM, fire.x, 1.92, fz - 0.16);                        // the chimney breast
      for (const [dx, r, rot] of [[-0.14, 0.055, 0.3], [0.12, 0.05, -0.25], [0, 0.045, 0]]) { const l = cyl(r, r, 0.55, mat(0x4a2e1e, null, { roughness: 0.9 }), fire.x + dx, 0.12 + (dx ? 0 : 0.08), fz - 0.3, cur); l.rotation.set(0, rot, Math.PI / 2); }
      for (const sx of [-0.55, 0.55]) { cyl(0.03, 0.035, 0.05, gold, fire.x + sx, 1.25, fz - 0.3); add(new THREE.CylinderGeometry(0.022, 0.024, 0.16, 12), mat(0xfff4dc), fire.x + sx, 1.36, fz - 0.3); }
      const paint2 = tex(512, 384, (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#1b2156'); sky.addColorStop(1, '#5a3a72');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 90; i++) { g.fillStyle = '#fff8d8'; g.fillRect(rand() * w, rand() * h * 0.6, 1.5, 1.5); }
        g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(400, 80, 40, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#241c40'; g.beginPath(); g.ellipse(160, 420, 330, 120, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#2f2654';
        const tw = (x, ww, hh, rf) => { g.fillRect(x - ww / 2, 330 - hh, ww, hh); g.beginPath(); g.moveTo(x - ww / 2 - 5, 330 - hh); g.lineTo(x, 330 - hh - rf); g.lineTo(x + ww / 2 + 5, 330 - hh); g.fill(); };
        g.fillRect(150, 250, 190, 80); tw(150, 34, 140, 50); tw(340, 30, 120, 44); tw(250, 44, 180, 60); tw(200, 20, 110, 34); tw(295, 22, 100, 30);
        g.fillStyle = '#ffd36e'; for (const [x, y] of [[148, 220], [250, 190], [250, 230], [338, 240], [200, 270], [290, 280], [230, 300], [320, 300]]) g.fillRect(x - 4, y, 8, 12);
        g.fillStyle = '#efe2b0'; g.font = 'italic 22px Georgia, serif'; g.textAlign = 'center';
      });
      picture(paint2, 0.9, 0.66, 0.06, gold, group(fire.x, 1.95, fz - 0.33, Math.PI));
    }
    // a wheel of candles hanging over the dining table
    const chand = { x: 7.4, y: 2.25, z: 2.8 };
    {
      const iron3 = mat(0x2a2622, null, { roughness: 0.5, metalness: 0.6 });
      add(new THREE.TorusGeometry(0.42, 0.018, 8, 48), iron3, chand.x, chand.y, chand.z).rotation.x = Math.PI / 2;
      for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3, ch = cyl(0.005, 0.005, H - chand.y, iron3, chand.x + Math.cos(a) * 0.2, (H + chand.y) / 2, chand.z + Math.sin(a) * 0.2); ch.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42); }
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; cyl(0.025, 0.02, 0.02, iron3, chand.x + Math.cos(a) * 0.42, chand.y + 0.02, chand.z + Math.sin(a) * 0.42); add(new THREE.CylinderGeometry(0.018, 0.02, 0.14, 12), mat(0xfff4dc), chand.x + Math.cos(a) * 0.42, chand.y + 0.1, chand.z + Math.sin(a) * 0.42); }
    }
    // ---- the garden: a pumpkin patch, a ring of glowing mushrooms, a glass greenhouse, a broom by the door ----
    const pumpkinGeo = (() => {
      const g2 = new THREE.SphereGeometry(1, 40, 24), p2 = g2.attributes.position;
      for (let i = 0; i < p2.count; i++) { const x = p2.getX(i), y = p2.getY(i), z = p2.getZ(i), a = Math.atan2(z, x), k = 1 + 0.07 * Math.cos(a * 10); p2.setXYZ(i, x * k, y * 0.78 - Math.abs(y) * 0.05, z * k); }
      g2.computeVertexNormals(); return g2;
    })();
    const orange = yardMat(0xe8822a), stemM = yardMat(0x6a5a2a), vine = yardMat(0x4a8a3a);
    const pumpkins = [];
    for (const [x, z, r] of [[1.0, -1.2, 0.26], [1.7, -1.05, 0.16], [2.35, -1.5, 0.2], [1.25, -2.0, 0.14], [2.0, -2.25, 0.3], [0.85, -2.7, 0.18]]) {
      const pg = group(x, 0, z, rand() * 6, mg);                   // (kept out of the bake: the big one can wobble)
      add(pumpkinGeo, orange, 0, r * 0.74, 0, pg).scale.setScalar(r);
      cyl(r * 0.08, r * 0.12, r * 0.35, stemM, 0, r * 1.55, 0, pg).rotation.z = 0.2;
      for (let k = 0; k < 3; k++) ball(1, vine, Math.cos(k * 2.1) * r * 1.2, 0.02, Math.sin(k * 2.1) * r * 1.2, pg, r * 0.6, 0.02, r * 0.35);
      pumpkins.push(pg);
    }
    // a little glass greenhouse on the west side of the lawn, glowing plants on its shelves
    const gh = { x0: 7.3, x1: 9.05, z0: -4.5, z1: -3.0 };
    {
      const frameG = yardMat(0x2f4a3a), gx = (gh.x0 + gh.x1) / 2, gz = (gh.z0 + gh.z1) / 2, wd = gh.x1 - gh.x0, dp = gh.z1 - gh.z0, eave = 1.5, ridge = 2.05;
      for (const x of [gh.x0, gh.x1]) for (const z of [gh.z0, gh.z1]) box(0.05, eave, 0.05, frameG, x, eave / 2, z);
      for (const x of [gh.x0, gh.x1]) box(0.05, 0.05, dp, frameG, x, eave, gz);
      for (const z of [gh.z0, gh.z1]) box(wd, 0.05, 0.05, frameG, gx, eave, z);
      box(0.05, 0.05, dp, frameG, gx, ridge, gz);
      for (const z of [gh.z0, gh.z1]) for (const s2 of [-1, 1]) { const r2 = box(Math.hypot(wd / 2, ridge - eave), 0.04, 0.04, frameG, gx + s2 * wd / 4, (eave + ridge) / 2, z); r2.rotation.z = -s2 * Math.atan2(ridge - eave, wd / 2); }
      box(wd - 0.2, 0.05, 0.4, yardMat(0x6b4f3c), gx, 0.7, gh.z0 + 0.3);                        // a potting bench along the back
      for (const x of [gh.x0 + 0.15, gh.x1 - 0.15]) box(0.05, 0.7, 0.35, yardMat(0x6b4f3c), x, 0.35, gh.z0 + 0.3);
      for (let k = 0; k < 5; k++) {
        const px = gh.x0 + 0.25 + k * (wd - 0.5) / 4, c = [0x8a5cff, 0x3fe0c0, 0xff6ad0, 0x6aff7a, 0xffd34d][k];
        cyl(0.07, 0.055, 0.12, yardMat(0xb06a4a), px, 0.79, gh.z0 + 0.3);
        for (let j = 0; j < 4; j++) { const a = j * 1.6 + k; cyl(0.006, 0.006, 0.18, vine, px + Math.cos(a) * 0.03, 0.92, gh.z0 + 0.3 + Math.sin(a) * 0.03).rotation.set(Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3); }
        add(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.2 }), px, 1.02, gh.z0 + 0.3);
      }
    }
    // a broom leaning on the house by the back door, for flying round the garden
    const yardBroom = group(3.35, 0.66, -0.12, 0, mg);
    yardBroom.rotation.x = 0.12;
    cyl(0.016, 0.018, 1.3, mat(0x7a5232, null, { roughness: 0.6 }), 0, 0.05, 0, yardBroom);
    add(new THREE.ConeGeometry(0.11, 0.38, 24, 1, true), mat(0xd9b46a, null, { roughness: 0.95, side: THREE.DoubleSide }), 0, -0.48, 0, yardBroom).rotation.x = Math.PI;
    cyl(0.03, 0.03, 0.04, mat(0x2a4a8a), 0, -0.3, 0, yardBroom);
    // ---- ordinary things in a wizard's home ----
    // a wizard's trunk at the foot of the big bed
    {
      const tg = group(2.5, 0, 7.7, Math.PI / 2), leather = mat(0x6a3a22, null, { roughness: 0.7 });
      box(0.75, 0.38, 0.42, leather, 0, 0.21, 0, tg);
      add(new THREE.CylinderGeometry(0.21, 0.21, 0.75, 20, 1, false, 0, Math.PI), leather, 0, 0.4, 0, tg).rotation.z = Math.PI / 2;
      for (const x of [-0.28, 0.28]) { box(0.04, 0.42, 0.44, brass2, x, 0.21, 0, tg); add(new THREE.CylinderGeometry(0.215, 0.215, 0.04, 20, 1, false, 0, Math.PI), brass2, x, 0.4, 0, tg).rotation.z = Math.PI / 2; }
      box(0.06, 0.08, 0.02, brass2, 0, 0.36, 0.215, tg);
    }
    // parchment, an inkpot and a quill's resting place on the dining table and on Natalie's desk
    const quillSpots = [[7.4, 0.77, 3.42, 0], [10.62, 0.785, -17.0, Math.PI / 2]];
    for (const [x, y, z, r] of quillSpots) {
      const pg2 = group(x, y, z, r);
      add(new THREE.BoxGeometry(0.2, 0.003, 0.15), mat(0xf0e2bc, null, { roughness: 0.9 }), 0, 0.002, 0, pg2);
      for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.13 - (k % 2) * 0.03, 0.001, 0.006), mat(0x3a2a40), -0.02, 0.0045, -0.045 + k * 0.025, pg2);
      cyl(0.02, 0.024, 0.04, mat(0x1e2a4a, null, { roughness: 0.2 }), 0.12, 0.02, 0.04, pg2);
    }
    // a grandfather clock in Natalie's living room: a starry face and a pendulum
    const clockAt = { x: 12.25, z: NAT.z1 - 0.17 };
    {
      const cg = group(clockAt.x, 0, clockAt.z, Math.PI), wood2 = mat(0x7a4a2a, null, { roughness: 0.6 });
      box(0.46, 0.4, 0.3, wood2, 0, 0.2, 0, cg); box(0.38, 1.1, 0.26, wood2, 0, 0.95, 0, cg); box(0.48, 0.5, 0.32, wood2, 0, 1.75, 0, cg);
      add(new THREE.ConeGeometry(0.3, 0.16, 4), wood2, 0, 2.08, 0, cg).rotation.y = Math.PI / 4;
      const faceTex = tex(256, 256, (g, w) => {
        g.fillStyle = '#1d2456'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 40; i++) { g.fillStyle = '#fff3c8'; g.fillRect(rand() * 256, rand() * 256, 2, 2); }
        g.fillStyle = '#e8c45a'; g.font = 'bold 26px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        for (let k = 1; k <= 12; k++) { const a = k * Math.PI / 6 - Math.PI / 2; g.fillText(['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][k - 1], 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); }
        g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(128, 70, 16, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1d2456'; g.beginPath(); g.arc(136, 64, 14, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#e8c45a'; g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2); g.stroke();
      });
      add(new THREE.CircleGeometry(0.18, 40), mat(0xffffff, faceTex, { roughness: 0.5 }), 0, 1.77, 0.162, cg);
      add(new THREE.PlaneGeometry(0.22, 0.75), mat(0x2a1a10, null, { roughness: 1 }), 0, 0.95, 0.131, cg);    // the pendulum's window
    }
    // a jar of sweets on Natalie's kitchen counter
    {
      const jx = 12.9, jz = NAT.z1 - 0.3;
      add(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xe8f4f0, roughness: 0.05, transparent: true, opacity: 0.35, side: THREE.DoubleSide }), jx, 1.0, jz);
      cyl(0.095, 0.095, 0.025, mat(0xd94a7a), jx, 1.11, jz);
      for (let k = 0; k < 22; k++) ball(0.022, mat([0xff6a8a, 0x6ad0ff, 0xffd34d, 0x8aff8a, 0xc08aff][k % 5], null, { roughness: 0.3 }), jx + (rand() - 0.5) * 0.12, 0.93 + rand() * 0.12, jz + (rand() - 0.5) * 0.12);
    }
    // the hanging head must stay movable, so the owl's head comes out of the bake
    mg.attach(owlHead);
    const owlYaw = owlHead.rotation.y;
    cur = root;

    // ---- moving things ----
    // floating candles: instanced (two draw calls), bobbing and flickering
    const spots2 = [];
    const scatterIn = (x0, x1, z0, z1, n) => { for (let i = 0; i < n; i++) spots2.push([x0 + rand() * (x1 - x0), 2.05 + rand() * 0.4, z0 + rand() * (z1 - z0), rand() * 6]); };
    scatterIn(0.4, 3.5, 0.5, 3.5, 9); scatterIn(5.3, 9.0, 1.0, 5.0, 8); scatterIn(4.0, 4.8, 4.2, 5.2, 2); scatterIn(0.4, 4.6, 5.8, 9.6, 8);
    scatterIn(5.5, 9.1, 5.7, 9.8, 6); scatterIn(5.4, 9.1, 10.4, 13.2, 6); scatterIn(3.9, 4.9, 10.1, 11.3, 1);
    scatterIn(9.8, 15.0, -14.0, -9.4, 10); scatterIn(9.8, 13.2, -17.0, -14.6, 5); scatterIn(13.6, 15.1, -17.1, -14.6, 3);   // Natalie's house
    const candleBody = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.022, 0.16, 12), mat(0xfff4dc, null, { roughness: 0.6, emissive: 0x332211 }), spots2.length);
    const flame = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc46a }), spots2.length);
    candleBody.castShadow = false; flame.castShadow = false;
    candleBody.frustumCulled = flame.frustumCulled = false;
    mg.add(candleBody, flame);
    hideFromAO.push(flame);
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v4 = new THREE.Vector3(), sc4 = new THREE.Vector3();
    // their warm light: one flickering light in each main room
    const glow = [[1.9, 2.2, 2.0], [7.2, 2.2, 3.0], [2.4, 2.2, 7.8], [7.2, 2.2, 11.8], [12.0, 2.2, -11.5], [11.4, 2.2, -15.8]].map(([x, y, z]) => { const l = new THREE.PointLight(0xffc080, 0, 7, 2); l.position.set(x, y, z); root.add(l); return l; });
    // the fire: flames that sway and flicker (soft additive sprites), embers and a warm light
    const flameTex = tex(128, 256, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h * 0.72, 4, w / 2, h * 0.6, h * 0.55);
      gr.addColorStop(0, 'rgba(255,250,210,1)'); gr.addColorStop(0.25, 'rgba(255,200,80,0.95)'); gr.addColorStop(0.6, 'rgba(255,110,30,0.6)'); gr.addColorStop(1, 'rgba(255,60,10,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(w / 2, 0); g.bezierCurveTo(w * 0.95, h * 0.45, w * 0.95, h, w / 2, h); g.bezierCurveTo(w * 0.05, h, w * 0.05, h * 0.45, w / 2, 0); g.fill();
    });
    const flameMat = new THREE.MeshBasicMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const flames = [[-0.24, 0.7], [-0.12, 0.9], [0, 1.15], [0.12, 0.95], [0.24, 0.75], [-0.05, 0.6], [0.07, 0.65]].map(([dx, hk], i) => { const f = add(new THREE.PlaneGeometry(0.26, 0.42), flameMat, fire.x + dx, 0.38, fire.z - 0.3 + (i % 3) * 0.025, mg); f.castShadow = false; f.renderOrder = 2; f.userData.dx = dx; f.userData.hk = hk; return f; });
    const embers = add(new THREE.BoxGeometry(0.5, 0.04, 0.22), new THREE.MeshBasicMaterial({ color: 0xff7a30 }), fire.x, 0.08, fire.z - 0.3, mg);
    const fireLight = new THREE.PointLight(0xff8a3a, 0, 5.5, 2); fireLight.position.set(fire.x, 0.55, fire.z - 0.6); root.add(fireLight);
    const chandFlames = Array.from({ length: 8 }, (_, k) => { const a = k * Math.PI / 4; const f = add(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc46a }), chand.x + Math.cos(a) * 0.42, chand.y + 0.19, chand.z + Math.sin(a) * 0.42, mg); f.castShadow = false; return f; });
    hideFromAO.push(...flames, embers, ...chandFlames);
    // the greenhouse's glass (see-through, so it is kept out of the shadow and AO passes)
    {
      const glassM = new THREE.MeshStandardMaterial({ color: 0xcfe8e0, roughness: 0.1, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
      const gx = (gh.x0 + gh.x1) / 2, gz = (gh.z0 + gh.z1) / 2, wd = gh.x1 - gh.x0, dp = gh.z1 - gh.z0, eave = 1.5, ridge = 2.05;
      const panes = [];
      for (const z of [gh.z0, gh.z1]) { const p2 = add(new THREE.PlaneGeometry(wd, eave), glassM, gx, eave / 2, z, mg); panes.push(p2); }
      for (const x of [gh.x0, gh.x1]) { const p2 = add(new THREE.PlaneGeometry(dp, eave), glassM, x, eave / 2, gz, mg); p2.rotation.y = Math.PI / 2; panes.push(p2); }
      for (const s2 of [-1, 1]) { const p2 = add(new THREE.PlaneGeometry(Math.hypot(wd / 2, ridge - eave), dp), glassM, gx + s2 * wd / 4, (eave + ridge) / 2, gz, mg); p2.rotation.set(-Math.PI / 2, s2 * Math.atan2(ridge - eave, wd / 2), Math.PI / 2); panes.push(p2); }
      panes.forEach(p2 => { p2.castShadow = false; p2.receiveShadow = false; });
      hideFromAO.push(...panes);
    }
    // a ring of glowing mushrooms on the lawn
    const ring = { x: 4.6, z: -4.6 };
    const shrooms = [];
    for (let k = 0; k < 11; k++) {
      const a = k / 11 * Math.PI * 2, x = ring.x + Math.cos(a) * 0.62, z = ring.z + Math.sin(a) * 0.62, h = 0.025 + (k % 3) * 0.006, c = k % 2 ? 0x46e6d0 : 0xb07aff;   // small enough to step over
      cyl(0.012, 0.016, h, yardMat(0xf0ead8), x, h / 2, z, mg);
      const cap = add(new THREE.SphereGeometry(0.022 + (k % 3) * 0.005, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1 }), x, h, z, mg);
      cap.userData.ph = k; shrooms.push(cap);
    }
    // paper lanterns drifting over the garden and the meadow
    const lanterns = [];
    for (let k = 0; k < 12; k++) {
      const lg = group(1 + rand() * 7.5, 2.6 + rand() * 0.9, -0.8 - rand() * (k < 8 ? 6 : 12), 0, mg);
      add(new THREE.CylinderGeometry(0.09, 0.07, 0.16, 12), new THREE.MeshBasicMaterial({ color: 0xffb75e }), 0, 0, 0, lg);
      cyl(0.095, 0.095, 0.015, mat(0x7a2a2a), 0, 0.085, 0, lg);
      lg.userData.base = lg.position.clone(); lg.userData.ph = rand() * 6;
      lanterns.push(lg);
    }
    // fireflies over the grass
    const nF = 90, fPos = new Float32Array(nF * 3), fSeed = Array.from({ length: nF }, () => [0.4 + rand() * 8.6, 0.25 + rand() * 1.2, -0.6 - rand() * 12.4, rand() * 6]);
    const fGeo = new THREE.BufferGeometry(); fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    const fireflies = new THREE.Points(fGeo, new THREE.PointsMaterial({ color: 0xd8ff7a, size: 0.035, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    fireflies.frustumCulled = false;
    mg.add(fireflies);
    hideFromAO.push(fireflies, ...shrooms, ...lanterns);
    let pumpkinPop = 0;
    // quills that write by themselves
    const quills = quillSpots.map(([x, y, z, r]) => {
      const q = group(x, y + 0.12, z, r, mg);
      const feather = add(new THREE.SphereGeometry(1, 12, 8), mat(0xf4f0e8, null, { roughness: 0.8 }), 0, 0.09, 0, q); feather.scale.set(0.012, 0.09, 0.03);
      cyl(0.002, 0.003, 0.2, mat(0x2a2a2a), 0, 0.02, 0, q);
      q.userData.base = [x, y + 0.12, z, r];
      return q;
    });
    // knitting needles knitting a scarf by themselves, over the little sofa
    const knit = group(0.5, 1.5, 2.0, Math.PI / 2, mg);
    const needles = [-1, 1].map(s2 => { const n = cyl(0.004, 0.004, 0.3, mat(0xc0c8d0, null, { metalness: 0.6, roughness: 0.3 }), s2 * 0.03, 0, 0, knit); n.rotation.z = s2 * 0.5; return n; });
    const scarfTex2 = tex(32, 256, (g) => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#e8b84a' : '#8e1b22'; g.fillRect(0, i * 16, 32, 16); } });
    const knitScarf = add(new THREE.PlaneGeometry(0.1, 1), mat(0xffffff, scarfTex2, { side: THREE.DoubleSide, roughness: 0.9 }), 0, -0.25, 0, knit);
    ball(0.05, mat(0x8e1b22, null, { roughness: 0.9 }), 0.14, -0.05, 0, knit);
    // a model of the planets turning on top of the book case
    const orrery = group(0.6, 2.02, ZL - 0.17, 0, mg);
    cyl(0.05, 0.07, 0.03, brass2, 0, 0.015, 0, orrery); cyl(0.006, 0.006, 0.18, brass2, 0, 0.1, 0, orrery);
    ball(0.035, new THREE.MeshBasicMaterial({ color: 0xffd34d }), 0, 0.2, 0, orrery);
    const planets = [[0.07, 0.012, 0xb07a5a, 2.0], [0.11, 0.016, 0x5aa8ff, 1.2], [0.15, 0.014, 0xff7a5a, 0.8], [0.2, 0.024, 0xe8c48a, 0.45]].map(([r, sz, c, sp]) => {
      const arm = group(0, 0.2, 0, 0, orrery);
      cyl(0.002, 0.002, r, brass2, r / 2, 0, 0, arm).rotation.z = Math.PI / 2;
      ball(sz, mat(c, null, { roughness: 0.5 }), r, 0, 0, arm);
      arm.userData.sp = sp; return arm;
    });
    // the clock's hands and pendulum
    const clockG = group(clockAt.x, 0, clockAt.z, Math.PI, mg);
    const handH = box(0.012, 0.09, 0.004, brass2, 0, 1.77, 0.172, clockG), handM = box(0.008, 0.14, 0.004, brass2, 0, 1.77, 0.174, clockG);
    handH.geometry.translate(0, 0.045, 0); handM.geometry.translate(0, 0.07, 0); handH.position.y = handM.position.y = 1.77;
    const pend = group(0, 1.3, 0.14, 0, clockG);
    cyl(0.004, 0.004, 0.5, brass2, 0, -0.25, 0, pend); ball(0.05, brass2, 0, -0.52, 0, pend, 1, 1, 0.3);
    // the moving portrait: a wizard cat in her frame, who blinks, waves and lifts her hat
    const portrait = (() => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 682;
      const g = c.getContext('2d'), t2 = new THREE.CanvasTexture(c); t2.colorSpace = THREE.SRGBColorSpace;
      return { t: t2, draw(tt) {
        const bg = g.createLinearGradient(0, 0, 0, 682); bg.addColorStop(0, '#3a2a6e'); bg.addColorStop(1, '#7a4a6a'); g.fillStyle = bg; g.fillRect(0, 0, 512, 682);
        g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(420, 90, 34, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 30; i++) { g.globalAlpha = 0.5 + 0.5 * Math.sin(tt * 2 + i); g.fillStyle = '#fff8d8'; g.fillRect((i * 97) % 512, (i * 61) % 300, 3, 3); } g.globalAlpha = 1;
        g.fillStyle = '#6a3a22'; g.fillRect(0, 560, 512, 122);                                     // the sill she sits on
        g.fillStyle = '#2b2459'; g.beginPath(); g.ellipse(256, 520, 120, 80, 0, 0, Math.PI * 2); g.fill();   // her robe
        const wasW = wizardArt; wizardArt = !((tt % 6) > 4.6 && (tt % 6) < 5.4); drawKitty(g, 256, 340 - Math.max(0, Math.sin(tt * 0.9)) * 6, 170); wizardArt = wasW;
        const wave = Math.sin(tt * 6) * 0.5 * Math.max(0, Math.sin(tt * 0.7));                     // now and then she waves
        g.save(); g.translate(360, 470); g.rotate(-0.8 + wave); g.fillStyle = '#2b2459'; g.fillRect(-18, -90, 36, 90); g.fillStyle = '#fff3e8'; g.beginPath(); g.arc(0, -95, 22, 0, Math.PI * 2); g.fill(); g.restore();
        if ((tt % 4) < 0.15) { g.fillStyle = '#fff3e8'; for (const k of [-1, 1]) g.fillRect(256 + k * 0.22 * 170 - 14, 340 + 0.04 * 170 - 18, 28, 30); }   // a blink
        t2.needsUpdate = true;
      } };
    })();
    let portraitWait = 0;
    // the cauldron's brew: a glowing green surface and bubbles rising from it
    const brew = add(new THREE.CircleGeometry(0.23, 32), new THREE.MeshStandardMaterial({ color: 0x3fd060, emissive: 0x2fbf50, emissiveIntensity: 1.2, roughness: 0.2 }), cauldron.x, 0.47, cauldron.z, mg);
    brew.rotation.x = -Math.PI / 2; brew.castShadow = false;
    const bubbles = Array.from({ length: 7 }, (_, i) => { const b = ball(0.02 + (i % 3) * 0.008, brew.material, cauldron.x, 0.48, cauldron.z, mg); b.userData.t = i / 7; return b; });
    // the floating spell book over the coffee table, with motes of gold circling it
    const bookG = group(2.7, 0.95, 1.75, 0, mg);
    {
      const cover = mat(0x6e1d24, null, { roughness: 0.6 }), page = mat(0xf6ecd2, null, { roughness: 0.9 });
      for (const s2 of [-1, 1]) {
        const half = group(0, 0, 0, 0, bookG);
        half.rotation.z = s2 * 0.18;
        box(0.17, 0.008, 0.24, cover, s2 * 0.088, 0, 0, half);
        box(0.16, 0.02, 0.22, page, s2 * 0.085, 0.012, 0, half);
      }
    }
    const motes = Array.from({ length: 6 }, (_, i) => ball(0.008, new THREE.MeshBasicMaterial({ color: 0xffe08a }), 0, 0, 0, bookG));
    hideFromAO.push(...motes, ...bubbles);
    // drifting sparkles in the air
    const nSp = 140, spPos = new Float32Array(nSp * 3), spSeed = [];
    const rooms = [[0.3, 3.6, 0.3, 3.7], [5.2, 9.2, 0.8, 5.2], [0.3, 4.7, 5.6, 9.8], [5.3, 9.2, 10.2, 13.4], [9.8, 15.0, -14.0, -9.4]];
    for (let i = 0; i < nSp; i++) { const r = rooms[i % rooms.length]; spSeed.push([r[0] + rand() * (r[1] - r[0]), 1.1 + rand() * 1.4, r[2] + rand() * (r[3] - r[2]), rand() * 6]); }
    const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const sparkles = new THREE.Points(spGeo, new THREE.PointsMaterial({ color: 0xffe6a0, size: 0.025, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    sparkles.frustumCulled = false;
    root.add(sparkles); hideFromAO.push(sparkles);
    let t = 0, flare = 0, hoot = 0;
    magicTick = dt => {
      if (!magic.on) return;
      t += dt; flare = Math.max(0, flare - dt * 0.8); hoot = Math.max(0, hoot - dt);
      spots2.forEach(([x, y, z, ph], i) => {
        const yy = y + Math.sin(t * 0.8 + ph) * 0.04;
        m4.compose(v4.set(x, yy, z), q4, sc4.set(1, 1, 1)); candleBody.setMatrixAt(i, m4);
        const f = 1 + 0.25 * Math.sin(t * 13 + ph * 5) + 0.15 * Math.sin(t * 7.3 + ph) + flare;
        m4.compose(v4.set(x, yy + 0.1, z), q4, sc4.set(f * 0.8, f * 1.6, f * 0.8)); flame.setMatrixAt(i, m4);
      });
      candleBody.instanceMatrix.needsUpdate = flame.instanceMatrix.needsUpdate = true;
      glow.forEach((l, i) => { l.intensity = (1.7 + 0.15 * Math.sin(t * 9 + i) + 0.08 * Math.sin(t * 23 + i * 2)) * (1 + flare * 2); });
      bubbles.forEach(b => { const k = (b.userData.t + t * 0.35) % 1, a = b.userData.t * 20; b.position.set(cauldron.x + Math.cos(a) * 0.12 * (1 - k), 0.47 + k * 0.25, cauldron.z + Math.sin(a) * 0.12 * (1 - k)); b.scale.setScalar(1 - k * 0.7); });
      brew.material.emissiveIntensity = 1.1 + 0.25 * Math.sin(t * 3) + flare;
      bookG.position.y = 0.95 + Math.sin(t * 1.3) * 0.05; bookG.rotation.y = t * (0.3 + flare * 4); bookG.rotation.x = Math.sin(t * 0.9) * 0.08;
      motes.forEach((m, i) => { const a = t * 1.5 + i * Math.PI / 3; m.position.set(Math.cos(a) * 0.22, 0.05 + Math.sin(a * 2) * 0.05, Math.sin(a) * 0.22); });
      for (let i = 0; i < nSp; i++) { const [x, y, z, ph] = spSeed[i]; spPos.set([x + Math.sin(t * 0.3 + ph) * 0.15, y + Math.sin(t * 0.5 + ph * 2) * 0.12, z + Math.cos(t * 0.27 + ph) * 0.15], i * 3); }
      spGeo.attributes.position.needsUpdate = true;
      sparkles.material.opacity = 0.55 + 0.25 * Math.sin(t * 2);
      owlHead.rotation.y = owlYaw + (hoot > 0 ? Math.sin(hoot * 6) * 1.2 : Math.sin(t * 0.4) * 0.6);
      owlHead.position.y = 1.42 + (hoot > 0 ? Math.abs(Math.sin(hoot * 10)) * 0.02 : 0);
      flames.forEach((f, i) => { const k = f.userData.hk * (1 + 0.25 * Math.sin(t * (9 + i) + i * 2) + 0.12 * Math.sin(t * 21 + i)); f.scale.set(1 + 0.12 * Math.sin(t * 6 + i), k, 1); f.position.y = 0.12 + 0.21 * k; f.position.x = fire.x + f.userData.dx + Math.sin(t * 3.3 + i) * 0.025; });
      flameMat.opacity = 0.85 + 0.15 * Math.sin(t * 17);
      fireLight.intensity = (2.4 + 0.4 * Math.sin(t * 11) + 0.25 * Math.sin(t * 27)) * (1 + flare);
      chandFlames.forEach((f, i) => { const k = 1 + 0.25 * Math.sin(t * 12 + i * 3); f.scale.set(0.8 * k, 1.6 * k, 0.8 * k); });
      shrooms.forEach(c => { c.material.emissiveIntensity = 0.7 + 0.5 * Math.sin(t * 1.5 + c.userData.ph) + flare; });
      lanterns.forEach(l => { const b = l.userData.base, ph = l.userData.ph; l.position.set(b.x + Math.sin(t * 0.2 + ph) * 0.4, b.y + Math.sin(t * 0.7 + ph) * 0.12, b.z + Math.cos(t * 0.17 + ph) * 0.4); l.rotation.y = t * 0.3 + ph; });
      for (let i = 0; i < nF; i++) { const [x, y, z, ph] = fSeed[i]; fPos.set([x + Math.sin(t * 0.6 + ph) * 0.35, y + Math.sin(t * 1.1 + ph * 2) * 0.15, z + Math.cos(t * 0.5 + ph) * 0.35], i * 3); }
      fGeo.attributes.position.needsUpdate = true;
      fireflies.material.opacity = 0.55 + 0.4 * Math.abs(Math.sin(t * 2.3));
      pumpkinPop = Math.max(0, pumpkinPop - dt);
      quills.forEach((q, i) => { const [x, y, z, r] = q.userData.base, a = t * 3 + i; const dx = Math.sin(a * 2.3) * 0.05, dz = ((t * 0.08 + i * 0.3) % 1) * 0.1 - 0.05; q.position.set(x + Math.cos(r) * dx + Math.sin(r) * dz, y + Math.abs(Math.sin(a * 4)) * 0.01, z - Math.sin(r) * dx + Math.cos(r) * dz); q.rotation.set(0.5 + Math.sin(a * 4) * 0.1, r, 0.3); });
      needles.forEach((n, i) => { n.rotation.z = (i ? 1 : -1) * (0.5 + Math.sin(t * 8 + i * Math.PI) * 0.25); });
      const len = 0.3 + ((t * 0.04) % 1) * 0.7; knitScarf.scale.y = len; knitScarf.position.y = -0.05 - len / 2; knitScarf.rotation.y = Math.sin(t * 0.8) * 0.2;
      knit.position.y = 1.5 + Math.sin(t * 1.2) * 0.03;
      orrery.rotation.y = t * 0.2; planets.forEach(p2 => { p2.rotation.y = t * p2.userData.sp; });
      handM.rotation.z = -t * 0.5; handH.rotation.z = -t * 0.04; pend.rotation.z = Math.sin(t * 2.5) * 0.25;
      portraitWait -= dt; if (portraitWait <= 0) { portraitWait = 0.1; portrait.draw(t); }
      pumpkins[4].scale.setScalar(1 + Math.sin(pumpkinPop * 14) * 0.12 * pumpkinPop);
    };
    // Everything pastel in both houses takes a deep jewel colour while the magic is on:
    // pinks become crimson, yellows gold, greens forest green, blues navy, lilacs plum;
    // white-painted furniture becomes dark walnut and white cloth old parchment; patterned
    // things (rugs, quilts, cushions, wood grain) are dyed a deep rose.
    const recolor = new Map();
    {
      const skip = new Set([wallMat, inner, floor.material, ceilMat, cut, houseSkinMat, ...yardMats, ...roofMats, ...Object.values(magicExtras).flat()]);
      const hsl = {}, deep = (c, hasMap, rough) => {
        c.getHSL(hsl, THREE.SRGBColorSpace);
        const out = new THREE.Color();
        if (hasMap) return out.copy(c).multiply(new THREE.Color().setRGB(0.9, 0.72, 0.68, THREE.SRGBColorSpace));
        if (hsl.s < 0.12) {
          if (hsl.l < 0.78) return null;
          return out.setHex(rough <= 0.6 ? 0xa0703f : 0xf2e7cc);          // honey oak, or cream parchment
        }
        if (hsl.l < 0.55) return null;
        const h = hsl.h;
        const [th, ts, tl] = h < 0.05 || h > 0.85 ? [0.98, 0.6, 0.45] : h < 0.18 ? [0.11, 0.7, 0.56] : h < 0.48 ? [0.38, 0.42, 0.4] : h < 0.7 ? [0.62, 0.48, 0.45] : [0.8, 0.4, 0.46];
        return out.setHSL(th, ts, tl, THREE.SRGBColorSpace);
      };
      scene.traverse(o => {
        if (!o.isMesh) return;
        for (let q = o; q; q = q.parent) if (q === mg || q === outside) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m || recolor.has(m) || skip.has(m) || !m.color || !m.isMeshStandardMaterial || m.vertexColors || m.transparent || (m.metalness || 0) > 0.5 || (m.roughness ?? 1) < 0.2 || (m.transmission || 0) > 0) continue;
          if (m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) continue;
          const d = deep(m.color, !!m.map, m.roughness ?? 1);
          if (d) recolor.set(m, [m.color.clone(), d]);
        }
      });
    }
    function setMagic(on) {
      magic.on = on;
      for (const [m, [plain, rich]] of recolor) m.color.copy(on ? rich : plain);
      if (!on) fireLight.intensity = 0;
      wallMat.map = on ? stoneWallTex : keep.wallMap; wallMat.bumpMap = on ? stoneWallTex : keep.wallBump; wallMat.bumpScale = on ? 1.4 : 0.5; wallMat.needsUpdate = true;
      inner.map = on ? stoneWallTex : keep.innerMap; inner.needsUpdate = true;
      floor.material.color.set(on ? 0xc49a6c : 0xffffff);
      ceilMat.map = on ? nightTex : null; ceilMat.emissiveMap = on ? nightTex : null;
      ceilMat.emissive.set(on ? 0xffffff : 0x000000); ceilMat.emissiveIntensity = on ? 0.7 : 0; ceilMat.color.set(on ? 0xffffff : 0xfffaf4); ceilMat.needsUpdate = true;
      houseSkinMat.map = houseSkinMat.emissiveMap = on ? stoneWallTex : keep.skinMap; houseSkinMat.needsUpdate = true;
      for (const m of roofMats) m.color.set(on ? 0x7a7f96 : 0xffffff);              // slate grey, or pink again
      // Natalie's house too
      const back = m => { const k = keepX.get(m); m.map = k.map; m.bumpMap = k.bump; m.bumpScale = k.bs; m.color.copy(k.color); m.emissiveMap = k.em; m.emissiveIntensity = k.emI; if (k.emC) m.emissive.copy(k.emC); m.needsUpdate = true; };
      for (const m of [...magicExtras.walls, ...magicExtras.inners]) { if (on) { m.map = stoneWallTex; if (m.bumpMap) { m.bumpMap = stoneWallTex; m.bumpScale = 1.4; } m.color.set(0xffffff); m.needsUpdate = true; } else back(m); }
      for (const m of magicExtras.floors) { if (on) m.color.set(0xc49a6c); else back(m); }
      for (const m of magicExtras.ceils) { if (on) { m.map = m.emissiveMap = nightTex; m.emissive.set(0xffffff); m.emissiveIntensity = 0.7; m.color.set(0xffffff); m.needsUpdate = true; } else back(m); }
      for (const m of magicExtras.skins) { if (on) { m.map = m.emissiveMap = stoneWallTex; m.color.set(0xffffff); m.needsUpdate = true; } else back(m); }
      for (const m of magicExtras.roofs) { if (on) m.color.set(0x7a7f96); else back(m); }
      mg.visible = sparkles.visible = on;
      tvShow.setMagic(on);
      wizardArt = on; redrawKitties();                                               // the kitten pictures, in wizard style or not
      for (const h2 of plushHats) h2.visible = on;
      if (on) portrait.draw(t);
      for (const [m, plain] of portraitMats) m.map = on ? portrait.t : plain;
      lightBoost.k = on ? 1.9 : 1;
      yard.fence.color.set(on ? 0x24242a : 0xf4eee8); yard.fence.emissive.set(on ? 0x24242a : 0xf4eee8);   // white pickets, or black iron railings
      for (const l of glow) l.intensity = 0;
    }
    Object.assign(magic, {
      set: setMagic, cauldron, owl, book: { x: 2.7, z: 1.75 }, broom: { x: XH + 0.13, z: 4.65, obj: broomG },
      flash() { flare = 1.2; }, hoot() { hoot = 1.6; }, pop() { pumpkinPop = 1.5; },
      ring, pumpkins: { x: 2.0, z: -2.25 }, yardBroom: { x: 3.35, z: -0.12, obj: yardBroom },
    });
    // bake the still things into a few meshes (one per material)
    stat.updateMatrixWorld(true);
    {
      const buckets = new Map();
      stat.traverse(o => { if (o.isMesh) { const k = o.material.uuid; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(o); } });
      const inv = stat.matrixWorld.clone().invert();
      for (const meshes of buckets.values()) {
        if (meshes.length < 2) continue;
        const parts = meshes.map(o => { const gg = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const n of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(n)) gg.deleteAttribute(n); if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2)); return gg.applyMatrix4(inv.clone().multiply(o.matrixWorld)); });
        const merged = new THREE.Mesh(mergeGeometries(parts), meshes[0].material);
        merged.castShadow = merged.receiveShadow = true;
        stat.add(merged);
        meshes.forEach(o => o.removeFromParent());
      }
    }
    setMagic(true);
  }

  // Almost nothing in the room moves. Fold every mesh that shares a material into one
  // world-space mesh (hundreds of draw calls become a few dozen), then freeze
  // all transforms.
  scene.updateMatrixWorld(true);
  {
    const special = new Set(hideFromAO), buckets = new Map();
    // Live things are tidied too, without losing their moving parts. A thing she can
    // carry is rigid, so all of it folds into a few meshes in its own space; a thing
    // that opens folds only the pieces that share a parent (a door's panels, say).
    // Anything live inside another live thing (clothes in a wardrobe) is its own.
    const fold = (meshes, into, place) => {
      if (meshes.length < 2) return;
      const parts = meshes.map(m => {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        return g.applyMatrix4(place(m));
      });
      const merged = new THREE.Mesh(mergeGeometries(parts), meshes[0].material);
      merged.castShadow = meshes[0].castShadow;
      merged.receiveShadow = true;
      into.add(merged);
      meshes.forEach(m => m.removeFromParent());
    };
    for (const it of interactables) {
      const inv = it.obj.matrixWorld.clone().invert(), groups = new Map();
      it.obj.traverse(o => {
        if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || special.has(o)) return;
        for (let p = o.parent; p !== it.obj; p = p.parent) if (live.has(p)) return;
        const home = it.kind === 'pick' ? it.obj : o.parent;
        const key = `${home.uuid}|${o.material.uuid}|${o.castShadow}`;
        if (!groups.has(key)) groups.set(key, { home, meshes: [] });
        groups.get(key).meshes.push(o);
      });
      for (const { home, meshes } of groups.values()) {
        fold(meshes, home, it.kind === 'pick' ? m => inv.clone().multiply(m.matrixWorld) : m => m.matrix);
      }
    }
    scene.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.renderOrder !== 0 || windCurtains.includes(o)) return;
      for (let p = o; p; p = p.parent) if (special.has(p) || live.has(p)) return;
      const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(o);
    });
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue;
      const parts = meshes.map(m => {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        return g.applyMatrix4(m.matrixWorld);
      });
      const merged = new THREE.Mesh(mergeGeometries(parts), meshes[0].material);
      merged.castShadow = meshes[0].castShadow;
      merged.receiveShadow = meshes[0].receiveShadow;
      scene.add(merged);
      meshes.forEach(m => m.removeFromParent());
      parts.forEach(g => g.dispose());
    }
  }
  scene.updateMatrixWorld(true);
  const freeze = o => { if (live.has(o)) return; o.matrixAutoUpdate = false; o.children.forEach(freeze); };
  freeze(scene);

  // The beams of light in the air are worked out in the pipeline by walking each
  // view ray through the home and asking, step by step, "can this point see the
  // sun?". That needs a depth picture of the home taken from the sun, and a map
  // of where, seen from above, the air is indoors: the courtyards must stay clear.
  const sunCam = new THREE.OrthographicCamera(sunBox.left, sunBox.right, sunBox.top, sunBox.bottom, sunBox.near, sunBox.far);
  const sunDepth = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: new THREE.DepthTexture(1024, 1024) });
  const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const MASK_X0 = -DEEP, CELL = 0.1;
  const indoorMask = (() => {
    const nx = Math.round((XE - MASK_X0) / CELL), nz = Math.round(ZK / CELL), data = new Uint8Array(nx * nz * 4);
    const inPlan = (x, z) => {
      let inside = false;
      for (let i = 0, j = footprint.length - 1; i < footprint.length; j = i++) {
        const [xi, zi] = footprint[i], [xj, zj] = footprint[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    const reveals = [[-DEEP, 0, LIVING_WIN], [-DEEP, 0, BED_WIN], [XB - DEEP, XB, KIDS_WIN]];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = MASK_X0 + (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      const on = inPlan(x, z) || reveals.some(([a, b, [z0, z1]]) => x > a && x < b && z > z0 && z < z1);
      data.fill(on ? 255 : 0, (j * nx + i) * 4, (j * nx + i) * 4 + 4);
    }
    const t = new THREE.DataTexture(data, nx, nz);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  })();
  const volumetric = {
    sunDepth: sunDepth.depthTexture,
    sunMatrix: new THREE.Matrix4(),
    sunDir,
    color: new THREE.Color(),
    density: 0.17,
    boxMin: new THREE.Vector3(MASK_X0 - CX, 0, -CZ),       // the home, including the window reveals
    boxMax: new THREE.Vector3(XE - CX, H, ZK - CZ),
    mask: indoorMask,
  };
  function renderSunDepth() {
    sunCam.position.copy(sun.position);
    sunCam.lookAt(sun.target.position);
    sunCam.updateMatrixWorld(true);
    const hidden = [...hideFromAO, ...windCurtains], was = hidden.map(o => o.visible);
    const bg = scene.background, auto = renderer.autoClear;
    hidden.forEach(o => { o.visible = false; });               // glass and the view outside do not block light
    scene.overrideMaterial = solid;
    scene.background = null;
    renderer.setRenderTarget(sunDepth);
    renderer.clear();
    renderer.render(scene, sunCam);
    scene.overrideMaterial = null;
    scene.background = bg;
    hidden.forEach((o, i) => { o.visible = was[i]; });
    renderer.autoClear = false;                                // then the blowing curtains, with their motion
    for (const c of windCurtains) {
      const own = c.material;
      c.material = c.userData.mask;
      renderer.render(c, sunCam);
      c.material = own;
    }
    renderer.autoClear = auto;
    renderer.setRenderTarget(null);
    volumetric.sunMatrix.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);
  }

  // Put the sun where it is `minutes` after sunrise (negative = before) and set
  // every light, the sky and the beams to match. Colours are linear RGB.
  const { lerp, smoothstep: ramp, DEG2RAD } = THREE.MathUtils;
  const blend = (out, a, b, t) => out.setRGB(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
  const landBase = new THREE.Color(0x7a8348);
  // outdoors (0 to 1): with the view out in the yard, the open sky lights things more
  let outK = 0, baseSky = 0.03, baseEnv = 0.06, moodLight = 1, flash = 0;
  const applyOutdoors = () => { skyFill.intensity = baseSky * (1 + 6 * outK) * moodLight * lightBoost.k + flash * 0.5; scene.environmentIntensity = baseEnv * (1 + 2 * outK) * moodLight * lightBoost.k; };

  // ---------- the sky's feelings ----------
  // The sky feels what the squirrel feels. A cloud with a face, low in the east, shows it;
  // the weather follows: happy brings a brighter sky with fewer clouds and a rainbow, sad
  // heavy grey cloud and rain, angry dark red cloud, rain and lightning, bored a dull grey
  // overcast, sleepy a dim violet sky with twinkling stars. Changes ease in over a second or two.
  const MOOD_KEYS = ['neutral', 'happy', 'sad', 'angry', 'bored', 'sleepy'];
  const skyFeel = { target: 'neutral', w: Object.fromEntries(MOOD_KEYS.map(k => [k, k === 'neutral' ? 1 : 0])), dawn: 0, t: 0, nextBolt: 4, shown: null, squash: 0 };
  const skyBase = { zenith: new THREE.Color(), horizon: new THREE.Color(), glow: new THREE.Color(), land: new THREE.Color(), cloud: new THREE.Color(), vol: new THREE.Color(), sun: 0, bounce: [] };
  function saveSkyBase(power, dawn) {
    skyBase.zenith.copy(sky.uZenith.value); skyBase.horizon.copy(sky.uHorizon.value); skyBase.glow.copy(sky.uGlow.value);
    skyBase.land.copy(sky.uLand.value); skyBase.cloud.copy(sky.uCloud.value); skyBase.vol.copy(volumetric.color);
    skyBase.sun = sun.intensity; skyBase.bounce = bounces.map(([l]) => l.intensity);
    skyFeel.dawn = dawn;
  }
  const grey = (c, k) => { const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; return c.lerp(new THREE.Color(l, l, l), k); };
  function applyMood() {
    const w = skyFeel.w, gloom = w.sad + w.angry;
    const bright = 1 + 0.3 * w.happy - 0.4 * w.sad - 0.5 * w.angry - 0.3 * w.bored - 0.45 * w.sleepy;
    const tint = new THREE.Color(1, 1, 1).lerp(new THREE.Color(1.5, 0.6, 0.55), w.angry).lerp(new THREE.Color(0.75, 0.7, 1.35), w.sleepy);
    const fade = 0.7 * w.sad + 0.55 * w.bored + 0.35 * w.angry;
    sky.uZenith.value.copy(skyBase.zenith).multiplyScalar(bright).multiply(tint); grey(sky.uZenith.value, fade);
    sky.uHorizon.value.copy(skyBase.horizon).multiplyScalar(bright).multiply(tint); grey(sky.uHorizon.value, fade);
    sky.uGlow.value.copy(skyBase.glow).multiplyScalar(Math.max(0.15, 1 - 0.8 * gloom - 0.5 * w.bored - 0.4 * w.sleepy));
    sky.uLand.value.copy(skyBase.land).multiplyScalar(Math.max(0.4, bright));
    sky.uCloud.value.copy(skyBase.cloud).multiplyScalar(1 - 0.55 * gloom - 0.2 * w.bored).multiply(tint); grey(sky.uCloud.value, 0.6 * w.sad + 0.5 * w.bored);
    sky.uCover.value = 0.16 * w.sad + 0.2 * w.angry + 0.12 * w.bored - 0.1 * w.happy;
    sky.uStars.value = w.sleepy * 1.4;
    sky.uFlash.value = flash;
    moodLight = Math.max(0.35, 1 + 0.15 * w.happy - 0.45 * w.sad - 0.4 * w.angry - 0.3 * w.bored - 0.35 * w.sleepy);
    sun.intensity = skyBase.sun * moodLight;
    bounces.forEach(([l], i) => { l.intensity = (skyBase.bounce[i] || 0) * moodLight; });
    volumetric.color.copy(skyBase.vol).multiplyScalar(moodLight);
    applyOutdoors();
  }

  // the cloud with a face
  const faceTex = {}, drawFace = mood => tex(512, 384, (g, W, Hh) => {
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[150, 230, 95], [250, 175, 120], [360, 215, 100], [430, 260, 70], [85, 275, 62], [250, 285, 100]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,170,190,0.55)';                                   // cheeks
    if (mood !== 'bored') for (const x of [165, 345]) { g.beginPath(); g.ellipse(x, 262, 30, 18, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = g.fillStyle = '#4a3b5c'; g.lineWidth = 11; g.lineCap = 'round';
    const eyeY = 215, ex = [200, 310];
    const arc = (x, y, r, a0, a1) => { g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); };
    if (mood === 'happy') {
      for (const x of ex) arc(x, eyeY + 8, 20, Math.PI * 1.1, Math.PI * 1.9);
      g.beginPath(); g.moveTo(205, 255); g.quadraticCurveTo(255, 330, 305, 255); g.closePath(); g.fill();
      g.fillStyle = '#ff8fab'; g.beginPath(); g.ellipse(255, 292, 22, 12, 0, 0, Math.PI * 2); g.fill();
    } else if (mood === 'sad') {
      for (const x of ex) { g.beginPath(); g.arc(x, eyeY, 13, 0, Math.PI * 2); g.fill(); }
      g.beginPath(); g.moveTo(178, 180); g.lineTo(215, 168); g.stroke(); g.beginPath(); g.moveTo(332, 180); g.lineTo(295, 168); g.stroke();
      arc(255, 312, 34, Math.PI * 1.15, Math.PI * 1.85);
      g.fillStyle = '#7cc4f2';
      for (const x of [195, 315]) { g.beginPath(); g.moveTo(x, 235); g.quadraticCurveTo(x - 14, 262, x, 268); g.quadraticCurveTo(x + 14, 262, x, 235); g.fill(); }
    } else if (mood === 'angry') {
      for (const x of ex) { g.beginPath(); g.arc(x, eyeY + 5, 12, 0, Math.PI * 2); g.fill(); }
      g.lineWidth = 13; g.beginPath(); g.moveTo(170, 175); g.lineTo(225, 195); g.stroke(); g.beginPath(); g.moveTo(340, 175); g.lineTo(285, 195); g.stroke();
      g.lineWidth = 11; g.beginPath(); g.moveTo(215, 290); g.lineTo(235, 278); g.lineTo(255, 290); g.lineTo(275, 278); g.lineTo(295, 290); g.stroke();
    } else if (mood === 'bored') {
      for (const x of ex) { g.beginPath(); g.arc(x, eyeY + 4, 14, 0, Math.PI); g.fill(); g.beginPath(); g.moveTo(x - 22, eyeY + 4); g.lineTo(x + 22, eyeY + 4); g.stroke(); }
      g.beginPath(); g.moveTo(225, 285); g.lineTo(290, 282); g.stroke();
      g.fillStyle = '#4a3b5c'; for (const x of [395, 420, 445]) { g.beginPath(); g.arc(x, 300, 6, 0, Math.PI * 2); g.fill(); }
    } else if (mood === 'sleepy') {
      for (const x of ex) arc(x, eyeY - 6, 20, Math.PI * 0.15, Math.PI * 0.85);
      g.beginPath(); g.ellipse(255, 285, 13, 16, 0, 0, Math.PI * 2); g.stroke();
      g.font = 'bold 52px sans-serif'; g.fillText('z', 380, 150); g.font = 'bold 38px sans-serif'; g.fillText('z', 420, 110);
    } else {
      for (const x of ex) { g.beginPath(); g.arc(x, eyeY, 13, 0, Math.PI * 2); g.fill(); }
      arc(255, 248, 34, Math.PI * 0.2, Math.PI * 0.8);
    }
  }, 1, 1);
  const faceMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...throughWindows });
  const skyFace = new THREE.Mesh(new THREE.PlaneGeometry(10, 7.5), faceMat);
  const faceHome = new THREE.Vector3(-Math.cos(0.35) * 33, 1.4 + 33 * Math.sin(0.24), -Math.sin(0.35) * 33);   // low in the east, a little south
  skyFace.position.copy(faceHome);
  skyFace.renderOrder = -0.5;
  outside.add(skyFace);
  // the rainbow, opposite the sun (west-south-west), when the sky is happy
  const rainbow = new THREE.Group();
  ['#ff5a5a', '#ff9f43', '#ffe14d', '#6fd36f', '#5aa9f0', '#6a6ae8', '#b06ae8'].forEach((c, i) => {
    const arcM = new THREE.Mesh(new THREE.TorusGeometry(15 - i * 0.42, 0.22, 6, 80, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, ...throughWindows }));
    rainbow.add(arcM);
  });
  rainbow.position.set(24, -4, -26);
  rainbow.lookAt(0, -4, 0);
  rainbow.renderOrder = -0.5;
  outside.add(rainbow);
  // rain: over the yard and the meadow (real, so it falls in front of things), and further
  // out, seen only through the windows and over the fences
  function rainField(n, spawn, material) {
    const pos = new Float32Array(n * 6), geo = new THREE.BufferGeometry(), drops = [];
    for (let i = 0; i < n; i++) { const p = spawn(); p.y = Math.random() * 9; drops.push(p); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const lines = new THREE.LineSegments(geo, material);
    lines.frustumCulled = false;
    lines.visible = false;
    return { lines, drops, spawn, pos };
  }
  const rainMat = o => new THREE.LineBasicMaterial({ color: 0xbfd8f2, transparent: true, opacity: 0, depthWrite: false, ...o });
  const W2 = (x, z) => new THREE.Vector3(x - CX, 0, z - CZ);
  const yardRain = rainField(900, () => {
    for (;;) {
      const x = YARD.x0 + Math.random() * (YARD.x1 - YARD.x0), z = MEADOW.z0 + Math.random() * (YARD.z1 - MEADOW.z0);
      if (!(x > NAT.x0 - 0.3 && x < NAT.x1 + 0.3 && z > NAT.z0 - 0.3 && z < NAT.z1 + 0.3)) return W2(x, z);
    }
  }, rainMat());
  const farRain = rainField(1400, () => { const a = Math.random() * Math.PI * 2, r = 7 + Math.random() * 16; return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); }, rainMat(throughWindows));
  scene.add(yardRain.lines); outside.add(farRain.lines);
  hideFromAO.push(yardRain.lines);
  function stepRain(field, dt, amount) {
    field.lines.visible = amount > 0.02;
    field.lines.material.opacity = 0.55 * amount;
    if (!field.lines.visible) return;
    const { drops, pos } = field;
    for (let i = 0; i < drops.length; i++) {
      const p = drops[i];
      p.y -= dt * 7;
      if (p.y < 0) { const q = field.spawn(); p.x = q.x; p.z = q.z; p.y = 8 + Math.random(); }
      pos.set([p.x, p.y, p.z, p.x - 0.03, p.y + 0.28, p.z], i * 6);
    }
    field.lines.geometry.attributes.position.needsUpdate = true;
  }
  function setSkyMood(mood) { skyFeel.target = MOOD_KEYS.includes(mood) ? mood : 'neutral'; }
  function tickSky(dt, camera) {
    const f = skyFeel, w = f.w, k = Math.min(1, dt * 1.2);
    f.t += dt;
    for (const m of MOOD_KEYS) w[m] += ((m === f.target ? 1 : 0) - w[m]) * k;
    // the face changes with a little squash and bounce
    if (f.shown !== f.target) { f.shown = f.target; faceMat.map = faceTex[f.target] ||= drawFace(f.target); faceMat.needsUpdate = true; f.squash = 1; }
    f.squash = Math.max(0, f.squash - dt * 2);
    const sq = Math.sin(f.squash * Math.PI * 2) * f.squash * 0.25;
    skyFace.scale.set(1 + sq, 1 - sq, 1);
    skyFace.position.copy(faceHome).add(new THREE.Vector3(0, Math.sin(f.t * 0.8) * 0.4 + (f.target === 'sleepy' ? -0.6 : 0), Math.sin(f.t * 0.5) * 0.3));
    if (camera) skyFace.lookAt(camera.position);
    const lit = 0.3 + 0.7 * f.dawn;
    faceMat.color.setRGB(lit, lit, lit).multiply(new THREE.Color(1, 1, 1).lerp(new THREE.Color(0.75, 0.6, 0.6), w.angry).lerp(new THREE.Color(0.72, 0.74, 0.8), w.sad + w.bored * 0.6).lerp(new THREE.Color(0.75, 0.72, 1), w.sleepy));
    for (const m of rainbow.children) m.material.opacity = 0.5 * w.happy * f.dawn;
    // lightning, when the sky is cross
    f.nextBolt -= dt;
    if (w.angry > 0.6 && f.nextBolt < 0) { flash = 1.2; f.nextBolt = 3 + Math.random() * 4; f.second = 0.18; }
    if (f.second !== undefined) { f.second -= dt; if (f.second < 0) { flash = Math.max(flash, 0.9); f.second = undefined; } }
    flash = Math.max(0, flash - dt * 6);
    const rain = Math.max(w.sad * 0.9, w.angry);
    stepRain(yardRain, dt, rain);
    stepRain(farRain, dt, rain);
    applyMood();
  }
  function setSun(minutes) {
    const el = 0.183 * minutes, az = 1.5 + 0.17 * minutes;                     // degrees up, degrees south of east
    sunDir.set(-Math.cos(az * DEG2RAD) * Math.cos(el * DEG2RAD), Math.sin(el * DEG2RAD), -Math.sin(az * DEG2RAD) * Math.cos(el * DEG2RAD));   // -x east, -z south
    const risen = ramp(el, 0, 0.7);                                            // how much of the disc is over the ridge
    const day = ramp(el, 0, 6), dawn = ramp(el, -0.3, 8);
    const power = risen * lerp(3, 11, ramp(el, 0.3, 6));

    blend(sun.color, [1, 0.10, 0.01], [1, 0.26, 0.05], day);                   // deep red, easing to orange
    sun.intensity = power;
    sun.position.copy(sunDir).multiplyScalar(14).add(sun.target.position);
    sun.updateMatrix();
    sun.updateMatrixWorld(true);
    baseSky = lerp(0.03, 0.1, dawn);
    for (const [light, full] of bounces) light.intensity = full * power / 11;
    baseEnv = lerp(0.06, 0.3, dawn);
    applyOutdoors();
    for (const m of yardMats) m.emissiveIntensity = lerp(0.02, 0.32, dawn);

    blend(sky.uZenith.value, [0.004, 0.008, 0.03], [0.02, 0.04, 0.14], dawn);
    blend(sky.uHorizon.value, [0.09, 0.03, 0.03], [0.5, 0.23, 0.11], dawn);
    blend(sky.uGlow.value, [0.45, 0.07, 0.01], [1.2, 0.5, 0.18], dawn);
    blend(sky.uLand.value, [0.05, 0.05, 0.07], [0.42, 0.36, 0.3], dawn);
    blend(sky.uCloud.value, [0.07, 0.045, 0.06], [0.85, 0.6, 0.5], dawn);
    sky.uDisc.value = 30;
    ground.material.color.copy(landBase).multiply(sky.uLand.value);
    for (const [m, tint] of townMats) m.emissive.copy(tint).multiply(sky.uHorizon.value).multiplyScalar(0.9);

    blend(volumetric.color, [1, 0.2, 0.04], [1, 0.46, 0.17], day).multiplyScalar(power / 11);
    saveSkyBase(power, dawn);
    applyMood();
    return { exposure: lerp(1.4, 1.0, ramp(el, 0, 4)), progress: ramp(minutes, SUNRISE.start, 35) };
  }
  // seconds of breeze so far, and how hard it is blowing (0..1); returns the current swell for the sound of it
  function setWind(seconds, strength) {
    wind.uTime.value = sky.uTime.value = seconds;                              // the clouds drift on the same clock
    wind.uWind.value = strength;
    return 0.55 + 0.45 * Math.sin(seconds * 0.6) * Math.sin(seconds * 0.23 + 1.3);
  }

  // Eases every door, window, wardrobe and switch towards its state. Returns the
  // ones that finished moving this frame (so the squirrel's map can be redrawn).
  function update(dt) {
    magicTick(dt);
    const settled = [];
    for (const it of interactables) {
      if (it.kind !== 'switch') continue;
      const goal = it.on ? 1 : 0;
      if (it.k === goal) continue;
      it.k = goal > it.k ? Math.min(goal, it.k + dt * it.speed) : Math.max(goal, it.k - dt * it.speed);
      it.apply(it.k * it.k * (3 - 2 * it.k));
      if (it.k === goal) settled.push(it);
    }
    tvShow.tick(dt);
    return settled;
  }

  setSun(SUNRISE.start);
  renderSunDepth();
  for (const o of outdoorOnly) o.visible = false;

  return { magic, setSkyMood, tickSky, get sunPower() { return sun.intensity; }, setOutdoors(k) { outK = k; applyOutdoors(); for (const o of outdoorOnly) o.visible = k > 0.5; }, hideFromAO, volumetric, setSun, setWind, renderSunDepth, lamps, setLamp, interactables, update, plan: { x: CX, z: CZ }, yard, inNatalie: v => v.x + CX > NAT.x0 && v.x + CX < NAT.x1 && v.z + CZ > NAT.z0 && v.z + CZ < NAT.z1 };
}
