// A second character: a little cream kitten in a sailor dress (white top, navy sailor
// collar with white stripes, a red neckerchief, a pleated navy skirt with a white band)
// and a tiny sailor hat. She is the squirrel's friend: she follows her about along the
// squirrel's own path (so she gets through doors the same way), sits and watches when
// the squirrel stops or plays, naps when the squirrel is sleepy, and joins in when the
// squirrel pets, hugs or dances with her.
//
// Built facing +z with her feet on y = 0, about 0.75 m tall.
import * as THREE from 'three';

const C = { fur: 0xfff3e8, inner: 0xf7b2c0, navy: 0x2b3d7c, white: 0xffffff, red: 0xd9354a, eye: 0x241a1c, nose: 0xf28ba0, blush: 0xff9fb4 };
const RADIUS = 0.15, KEEP = 0.85, SPEED = 1.0;

export function createKitten() {
  const soft = color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.8, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff2e6).multiplyScalar(0.5) });
  const glossy = color => new THREE.MeshStandardMaterial({ color, roughness: 0.25 });
  const fur = soft(C.fur), inner = soft(C.inner), navy = soft(C.navy), white = soft(C.white), red = soft(C.red);
  const g = new THREE.Group();
  g.name = 'kitten';
  g.rotation.order = 'YXZ';
  const mesh = (geo, m, parent, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const pivot = (parent, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p; };
  const ball = (r, w = 32, h = 20) => new THREE.SphereGeometry(r, w, h);
  const body = pivot(g, 0, 0, 0);                         // everything above the legs: it bobs and sits

  // legs and paws, peeping out under the skirt
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = pivot(g, s * 0.055, 0.12, 0);
    mesh(new THREE.CapsuleGeometry(0.036, 0.05, 6, 16), fur, hip, 0, -0.05, 0.01);
    mesh(ball(1), white, hip, 0, -0.1, 0.035).scale.set(0.045, 0.03, 0.055);
    legs.push(hip);
  }

  // the sailor dress: a pleated navy skirt with a white band, and a white top
  const skirtGeo = new THREE.LatheGeometry([[0.17, 0.07], [0.165, 0.09], [0.15, 0.15], [0.125, 0.21], [0.105, 0.26]].map(([r, y]) => new THREE.Vector2(r, y)), 96);
  {
    const p = skirtGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {                    // knife pleats: a sawtooth round the hem, fading towards the waist
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), saw = ((a / (Math.PI * 2) * 20) % 1 + 1) % 1;
      const k = 1 + 0.035 * (saw - 0.5) * THREE.MathUtils.smoothstep(0.24 - y, 0, 0.14);
      p.setXYZ(i, x * k, y, z * k);
    }
    skirtGeo.computeVertexNormals();
  }
  const skirtMat = navy.clone(); skirtMat.side = THREE.DoubleSide;
  const skirt = mesh(skirtGeo, skirtMat, body);
  skirt.scale.z = 0.9;
  const band = mesh(new THREE.TorusGeometry(0.157, 0.008, 6, 64), white, body, 0, 0.115, 0);
  band.rotation.x = Math.PI / 2; band.scale.set(1, 0.9, 1);
  const top = mesh(ball(1, 40, 28), white, body, 0, 0.33, 0);
  top.scale.set(0.11, 0.105, 0.095);
  // the sailor collar: a navy cape over the shoulders, square at the back, with two white stripes
  const collar = mesh(new THREE.CylinderGeometry(0.075, 0.125, 0.06, 40, 1, true), navy.clone(), body, 0, 0.405, -0.004);
  collar.material.side = THREE.DoubleSide;
  for (const [r, y] of [[0.118, 0.382], [0.1, 0.398]]) mesh(new THREE.TorusGeometry(r, 0.004, 6, 48), white, body, 0, y, -0.004).rotation.x = Math.PI / 2;
  const flap = mesh(new THREE.BoxGeometry(0.17, 0.12, 0.012), navy, body, 0, 0.35, -0.092);
  flap.rotation.x = -0.18;
  for (const [w, h] of [[0.15, 0.1], [0.12, 0.075]]) {     // the flap's two white stripes, as a frame
    for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.006, h, 0.004), white, flap, sx * w / 2, 0, -0.008);
    mesh(new THREE.BoxGeometry(w, 0.006, 0.004), white, flap, 0, -h / 2, -0.008);
  }
  // the red neckerchief: a knot and two little tails
  mesh(ball(0.022), red, body, 0, 0.375, 0.095).scale.set(1.2, 0.9, 0.8);
  for (const s of [-1, 1]) {
    const t = mesh(new THREE.ConeGeometry(0.022, 0.07, 4), red, body, s * 0.022, 0.335, 0.098);
    t.rotation.set(0.15, 0, Math.PI + s * 0.35);
  }

  // arms in puffed white sleeves
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = pivot(body, s * 0.1, 0.36, 0);
    mesh(ball(0.04), white, sh, s * 0.01, -0.01, 0).scale.set(1, 0.9, 1);
    mesh(new THREE.CapsuleGeometry(0.026, 0.07, 6, 12), fur, sh, s * 0.012, -0.07, 0);
    mesh(ball(0.03), fur, sh, s * 0.012, -0.12, 0.004);
    sh.rotation.z = s * 0.25;
    arms.push(sh);
  }

  // the head: big and round, with pointed ears, a white muzzle and a face
  const head = pivot(body, 0, 0.55, 0.01);
  mesh(ball(1, 48, 32), fur, head).scale.set(0.165, 0.145, 0.15);
  mesh(ball(1, 24, 16), white, head, 0, -0.045, 0.1).scale.set(0.075, 0.05, 0.05);
  for (const s of [-1, 1]) {
    const ear = pivot(head, s * 0.095, 0.105, -0.01);
    ear.rotation.z = -s * 0.32;
    mesh(new THREE.ConeGeometry(0.052, 0.1, 24), fur, ear, 0, 0.04, 0);
    mesh(new THREE.ConeGeometry(0.034, 0.07, 20), inner, ear, 0, 0.035, 0.016).scale.z = 0.5;
    ear.userData.side = s;
  }
  const ears = head.children.filter(o => o.userData.side);
  // eyes: open (big and glossy, with two highlights), closed (a gentle curve down) or happy (curved up)
  const eyes = { open: [], closed: [], happy: [] }, eyeMat = glossy(C.eye), shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lineMat = new THREE.MeshBasicMaterial({ color: C.eye });
  for (const s of [-1, 1]) {
    const e = pivot(head, s * 0.06, 0.005, 0.135);
    e.rotation.y = s * 0.3;
    const open = pivot(e, 0, 0, 0);
    mesh(ball(1, 24, 16), eyeMat, open).scale.set(0.026, 0.032, 0.016);
    mesh(ball(0.009, 12, 8), shine, open, s * -0.008, 0.012, 0.014);
    mesh(ball(0.0045, 8, 6), shine, open, s * 0.007, -0.01, 0.014);
    eyes.open.push(open);
    const closed = mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 16, Math.PI), lineMat, e, 0, 0.008, 0.01);
    closed.rotation.z = Math.PI;
    eyes.closed.push(closed);
    eyes.happy.push(mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 16, Math.PI), lineMat, e, 0, -0.01, 0.01));
  }
  mesh(ball(1, 16, 12), glossy(C.nose), head, 0, -0.022, 0.15).scale.set(0.014, 0.01, 0.009);
  for (const s of [-1, 1]) {                               // the little "w" mouth, and pink cheeks
    const m = mesh(new THREE.TorusGeometry(0.011, 0.0028, 6, 12, Math.PI), lineMat, head, s * 0.011, -0.036, 0.148);
    m.rotation.z = Math.PI;
    const b = mesh(new THREE.CircleGeometry(0.022, 20), new THREE.MeshBasicMaterial({ color: C.blush, transparent: true, opacity: 0.55 }), head, s * 0.1, -0.03, 0.118);
    b.rotation.y = s * 0.6;
    for (const k of [-1, 0, 1]) {                          // whiskers
      const w = mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.07, 4), lineMat, head, s * 0.1, -0.035 + k * 0.012, 0.11);
      w.rotation.set(0, s * 0.5, Math.PI / 2 + s * k * 0.15);
    }
  }
  // a tiny white sailor hat with a navy band and ribbons, tipped to one side
  const hat = pivot(head, 0, 0.138, -0.025);
  hat.rotation.set(-0.3, 0, 0);
  mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.04, 32), white, hat, 0, 0.022, 0);
  mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.01, 32), white, hat, 0, 0.002, 0);
  mesh(new THREE.CylinderGeometry(0.0565, 0.0565, 0.014, 32, 1, true), navy, hat, 0, 0.016, 0);
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.012, 0.045, 0.003), navy, hat, s * 0.01, -0.012, -0.06).rotation.z = s * 0.25;

  // the tail: a chain of segments rising behind her, each one waving a little after the last
  const tail = [];
  let seg = pivot(body, 0, 0.16, -0.12);
  for (let i = 0; i < 7; i++) {
    const r = 0.026 - i * 0.0018;
    mesh(new THREE.CapsuleGeometry(r, 0.035, 6, 12), fur, seg, 0, 0.02, -0.006).rotation.x = -0.3;
    tail.push(seg);
    seg = pivot(seg, 0, 0.04, -0.012);
  }
  mesh(ball(0.016, 12, 8), white, seg);                    // a white tip

  // ---------- the magic house's look: a wizard hat (instead of the sailor hat), a cape and a scarf ----------
  const wiz = [];
  let setScarfK = () => {};
  {
    const hatMat = soft(0x2b2459), gold2 = new THREE.MeshStandardMaterial({ color: 0xe8c45a, metalness: 0.6, roughness: 0.35 });
    const wh = pivot(head, 0, 0.13, -0.01);
    wh.rotation.set(-0.15, 0, -0.08);
    mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 32), hatMat, wh);
    const cone = mesh(new THREE.ConeGeometry(0.07, 0.21, 32, 6), hatMat, wh, 0, 0.11, 0);
    { const p = cone.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const k = (p.getY(i) + 0.105) / 0.21; p.setX(i, p.getX(i) + 0.04 * k * k); } cone.geometry.computeVertexNormals(); }
    mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.025, 32, 1, true), gold2, wh, 0, 0.018, 0);
    for (const [a, y] of [[0.4, 0.07], [2.6, 0.1], [4.4, 0.13]]) { const r = 0.068 * (1 - y / 0.21) + 0.002; mesh(new THREE.SphereGeometry(0.008, 8, 6), gold2, wh, Math.sin(a) * r, y, Math.cos(a) * r); }
    const capeMat = soft(0x1f1b33); capeMat.side = THREE.DoubleSide;
    const cape = mesh(new THREE.CylinderGeometry(0.09, 0.19, 0.33, 32, 1, true, Math.PI * 0.35, Math.PI * 1.3), capeMat, body, 0, 0.245, -0.005);
    cape.scale.z = 0.9;
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 32;
    const sg = sc.getContext('2d'); for (let i = 0; i < 16; i++) { sg.fillStyle = i % 2 ? '#e8b84a' : '#6b2a7a'; sg.fillRect(i * 16, 0, 16, 32); }
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
    setScarfK = (a, b) => { for (let i = 0; i < 16; i++) { sg.fillStyle = i % 2 ? b : a; sg.fillRect(i * 16, 0, 16, 32); } st.needsUpdate = true; };
    const scarf = mesh(new THREE.TorusGeometry(0.075, 0.026, 10, 32), new THREE.MeshStandardMaterial({ map: st, roughness: 0.9 }), body, 0, 0.42, 0);
    scarf.rotation.x = Math.PI / 2;
    wiz.push(wh, cape, scarf);
    wiz.forEach(o => { o.visible = false; });
  }
  function setWizard(on) { wiz.forEach(o => { o.visible = on; }); hat.visible = !on; }

  // ---------- behaviour ----------
  let walker = null, phase = 0, walk = 0, time = 0, sit = 0, heading = 0, idle = 0, stuck = 0, blinkIn = 3, blink = 0, twitch = 0;
  let react = null;                                       // { kind, t, sec }
  const trail = [], tmp = new THREE.Vector3();
  const face = which => { for (const k in eyes) eyes[k].forEach(o => { o.visible = k === which; }); };
  face('open');

  function freeAt(x, z) { return !walker || walker.isFree(x, z, RADIUS); }
  function place(x, z, h = heading) { g.position.set(x, 0, z); heading = h; trail.length = 0; }
  // somewhere free just behind the squirrel (for a start, or if she falls far behind)
  function hopNear(sq, h) {
    for (const r of [0.7, 0.9, 1.2, 0.5, 1.6]) for (let k = 0; k < 16; k++) {
      const a = h + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.4;
      const x = sq.x + Math.sin(a) * r, z = sq.z + Math.cos(a) * r;
      if (freeAt(x, z)) { place(x, z, Math.atan2(sq.x - x, sq.z - z)); g.scale.setScalar(0.3); return true; }
    }
    return false;
  }

  // dt; the squirrel's group; busy = an activity has her; mood = how the squirrel feels
  function update(dt, squirrel, { busy = false, mood = 'neutral' } = {}) {
    time += dt;
    const sq = squirrel.group.position;
    g.scale.setScalar(Math.min(1, g.scale.x + dt * 3));   // pops back to size after a hop
    if (!busy && sq.y < 0.06 && (!trail.length || Math.hypot(trail[trail.length - 1].x - sq.x, trail[trail.length - 1].z - sq.z) > 0.2)) {
      trail.push(new THREE.Vector3(sq.x, 0, sq.z));
      if (trail.length > 400) trail.shift();
    }
    const dx = sq.x - g.position.x, dz = sq.z - g.position.z, d = Math.hypot(dx, dz);
    let moving = false, wantFace = Math.atan2(dx, dz);
    if (react) {
      react.t += dt;
      if (react.t > react.sec) react = null;
    }
    if (!react) {
      if (d > 7 || stuck > 2.5) { hopNear(sq, squirrel.group.rotation.y); stuck = 0; }
      // how far she would walk along the squirrel's path to reach her
      while (trail.length && Math.hypot(trail[0].x - g.position.x, trail[0].z - g.position.z) < 0.15) trail.shift();
      let left = 0, from = g.position;
      for (const p of trail) { left += Math.hypot(p.x - from.x, p.z - from.z); from = p; }
      left += Math.hypot(sq.x - from.x, sq.z - from.z);
      if (trail.length && left > KEEP) {
        const goal = trail[0], gx = goal.x - g.position.x, gz = goal.z - g.position.z, gl = Math.hypot(gx, gz);
        const step = Math.min(gl, SPEED * (left > 2.5 ? 1.7 : 1) * dt), nx = g.position.x + gx / gl * step, nz = g.position.z + gz / gl * step;
        if (freeAt(nx, nz)) { g.position.x = nx; g.position.z = nz; stuck = 0; } else stuck += dt;
        moving = true;
        wantFace = Math.atan2(gx, gz);
        phase += step * 9;
      } else if (d < 0.42 && !busy) {                      // the squirrel walked right into her: shuffle out of the way
        const nx = g.position.x - dx / d * dt * 0.8, nz = g.position.z - dz / d * dt * 0.8;
        if (freeAt(nx, nz)) { g.position.x = nx; g.position.z = nz; moving = true; phase += dt * 6; }
      }
    }
    if (react && react.face !== undefined) wantFace = react.face;      // in a show she faces the way the squirrel does
    let dh = Math.atan2(Math.sin(wantFace - heading), Math.cos(wantFace - heading));
    heading += dh * Math.min(1, dt * (moving ? 10 : 3));
    idle = moving || react ? 0 : idle + dt;
    walk += ((moving ? 1 : 0) - walk) * Math.min(1, dt * 8);
    const sleepy = mood === 'sleepy' || (react && react.kind === 'nap');
    const wantSit = !moving && !react && (idle > 1.2 || busy) ? 1 : 0;
    sit += (wantSit - sit) * Math.min(1, dt * 4);

    // the pose
    const s = Math.sin(phase), dance = react && react.kind === 'dance', hug = react && (react.kind === 'hug' || react.kind === 'purr');
    g.rotation.y = heading;
    g.position.y = 0;
    body.position.y = Math.abs(s) * 0.018 * walk - 0.045 * sit + (dance ? Math.abs(Math.sin(time * 8)) * 0.05 : 0);
    body.rotation.z = Math.sin(phase) * 0.06 * walk + (dance ? Math.sin(time * 4) * 0.18 : 0);
    for (const [i, leg] of legs.entries()) leg.rotation.x = (i ? 1 : -1) * s * 0.6 * walk - 1.2 * sit;
    for (const [i, arm] of arms.entries()) {
      const side = i ? 1 : -1;
      arm.rotation.x = -side * s * 0.6 * walk + (dance ? -2.6 + Math.sin(time * 8 + i * Math.PI) * 0.3 : 0) + (hug ? -1.3 : 0) - 0.25 * sit;
      arm.rotation.z = side * (0.25 + (dance ? 0.4 : 0));
    }
    // she looks at the squirrel when she stops
    const look = moving ? 0 : THREE.MathUtils.clamp(Math.atan2(Math.sin(Math.atan2(dx, dz) - heading), Math.cos(Math.atan2(dx, dz) - heading)), -0.9, 0.9);
    head.rotation.y += (look - head.rotation.y) * Math.min(1, dt * 4);
    head.rotation.x = (sleepy ? 0.35 : -0.1 * sit) + Math.sin(time * 1.3) * 0.02;
    head.rotation.z = Math.sin(time * 0.9) * 0.05 + (react && react.kind === 'purr' ? Math.sin(time * 2) * 0.12 + 0.15 : 0);
    // ears twitch now and then
    twitch -= dt;
    if (twitch < -4 - Math.random() * 3) twitch = 0.25;
    for (const e of ears) e.rotation.x = twitch > 0 ? -0.35 * Math.sin(twitch * 12) : 0;
    // the tail waves, faster when she dances, curled round when she sits
    tail.forEach((t, i) => {
      t.rotation.x = -0.45 + 0.15 * i * (1 - sit) + sit * 0.25 + Math.sin(time * 2 - i * 0.5) * 0.06;
      t.rotation.z = Math.sin(time * (dance ? 6 : 2.2) - i * 0.6) * (0.12 + 0.05 * i) * (1 + walk);
    });
    // eyes: blinking, sleeping, or closed in a happy smile
    blinkIn -= dt;
    if (blinkIn < 0) { blink = 0.13; blinkIn = 2.5 + Math.random() * 3; }
    blink -= dt;
    face(sleepy ? 'closed' : (react && react.kind !== 'nap') || mood === 'happy' ? 'happy' : blink > 0 ? 'closed' : 'open');
    body.rotation.x = 0;
    if (react && SHOW[react.kind]) SHOW[react.kind](react.t);
  }

  // The shows she does with the squirrel (N), in step with her: the same moves at the same times.
  const ease = k => k * k * (3 - 2 * k), clamp01 = k => Math.min(1, Math.max(0, k));
  const pose = ({ y = 0, spin = 0, pitch = 0, legL = 0, legR = 0, armL = 0, armR = 0, spread = 0.25, headX = 0, roll = 0 }) => {
    body.position.y = y; body.rotation.x = pitch; body.rotation.z = roll;
    g.rotation.y = heading + spin;
    legs[0].rotation.x = legL; legs[1].rotation.x = legR;
    arms[0].rotation.x = armL; arms[1].rotation.x = armR;
    arms[0].rotation.z = -spread; arms[1].rotation.z = spread;
    head.rotation.y = 0; head.rotation.x = headX;
  };
  const SHOW = {
    float(t) {                                             // lifted by the squirrel's spell: up she floats, turning, paws out
      pose({ armL: -2.5, armR: -2.5, spread: 0.65, legL: 0.3, legR: -0.3 });
      g.position.y = Math.sin(Math.PI * Math.min(1, t / 3.4)) * 0.7;
      g.rotation.y = heading + t * 2;
    },
    jump(t) {                                              // two star jumps and a spinning one, then ta-da
      let at = 0;
      for (let i = 0; i < 3; i++) {
        const air = i === 2 ? 0.75 : 0.55;
        if (t < at + 0.16) { const k = ease((t - at) / 0.16); return pose({ y: -0.035 * k, legL: -0.6 * k, legR: -0.6 * k, pitch: 0.12 * k, armL: 0.6 * k, armR: 0.6 * k }); }
        at += 0.16;
        if (t < at + air) { const k = (t - at) / air; return pose({ y: 4 * (i === 2 ? 0.42 : 0.32) * k * (1 - k), spin: i === 2 ? ease(k) * Math.PI * 2 : 0, legL: -0.35, legR: 0.35, armL: -2.9, armR: -2.9, spread: 0.7 }); }
        at += air;
      }
      pose({ armL: -2.6, armR: -2.6, spread: 0.65 });
    },
    sing(t) {                                              // sways, arms open, singing to the sky
      const k = clamp01(t / 0.4), w = Math.sin(t * 2.2);
      pose({ roll: w * 0.1 * k, armL: (-0.9 + w * 0.25) * k, armR: (-0.9 - w * 0.25) * k, spread: 0.25 + 0.75 * k, headX: -0.25 * k });
      head.rotation.z = Math.sin(t * 2.2 + 0.5) * 0.12;
    },
    ballet(t) {                                            // up on her toes, two pirouettes, an arabesque and a curtsy
      if (t < 0.6) { const k = ease(t / 0.6); return pose({ y: 0.03 * k, armL: -2.9 * k, armR: -2.9 * k, spread: 0.25 - 0.1 * k }); }
      if (t < 2.3) { const k = (t - 0.6) / 1.7; return pose({ y: 0.03, spin: ease(k) * Math.PI * 4, legL: -0.9 * Math.min(1, k * 4), armL: -2.9, armR: -2.9, spread: 0.15 }); }
      const ab = { y: 0.03, pitch: 0.35, legL: 0, legR: 1.2, armL: -1.7, armR: 0.9, spread: 0.35, headX: -0.3 };
      if (t < 2.8) { const k = ease((t - 2.3) / 0.5), m = (a, b) => a + (b - a) * k; return pose({ y: 0.03, pitch: m(0, 0.35), legL: m(-0.9, 0), legR: m(0, 1.2), armL: -2.9 + (2.9 - 1.7) * k, armR: m(-2.9, 0.9), spread: m(0.15, 0.35), headX: m(0, -0.3) }); }
      if (t < 4.2) return pose({ ...ab, roll: Math.sin(t * 3) * 0.04 });
      const cu = { y: 0, pitch: 0.25, legR: 0, armL: 0.3, armR: 0.3, spread: 0.9, headX: 0.35 };
      if (t < 4.7) { const k = ease((t - 4.2) / 0.5), m = (a, b) => a + (b - a) * k; return pose({ y: m(0.03, 0), pitch: m(0.35, 0.25), legR: m(1.2, 0), armL: m(-1.7, 0.3), armR: m(0.9, 0.3), spread: m(0.35, 0.9), headX: m(-0.3, 0.35) }); }
      if (t < 5.4) return pose(cu);
      const k = ease(clamp01((t - 5.4) / 0.3));
      pose({ ...cu, pitch: 0.25 * (1 - k), headX: 0.35 * (1 - k) });
    },
  };

  // join the squirrel for a show: beside her (on her right if there is room, else her left),
  // facing the way she faces; if neither side is free and she is far off, she hops close
  function show(kind, sec, squirrel) {
    const sq = squirrel.group.position, h = squirrel.group.rotation.y;
    let spot = null;
    for (const side of [1, -1]) for (const r of [0.75, 0.95, 0.6]) {
      const x = sq.x - Math.cos(h) * r * side, z = sq.z + Math.sin(h) * r * side;
      if (!spot && freeAt(x, z)) spot = [x, z];
    }
    if (spot) {
      const far = Math.hypot(spot[0] - g.position.x, spot[1] - g.position.z) > 0.3;
      g.position.set(spot[0], 0, spot[1]);
      if (far) g.scale.setScalar(0.3);                     // a little pop as she arrives
    } else if (Math.hypot(sq.x - g.position.x, sq.z - g.position.z) > 2.5) hopNear(sq, h);
    heading = h;
    trail.length = 0;
    react = { kind, t: 0, sec, face: h };
  }

  return {
    group: g,
    update,
    setWalker(w) { walker = w; },
    place,
    hopNear,
    // the squirrel does something with her: 'purr' (being petted), 'dance', 'hug' or 'nap'
    react(kind, sec) { react = { kind, t: 0, sec }; },
    setWizard,
    setScarf: (a, b) => setScarfK(a, b),
    show,
    get busy() { return !!react; },
    headPosition: () => head.getWorldPosition(tmp).clone(),
  };
}
