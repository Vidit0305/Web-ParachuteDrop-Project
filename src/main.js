// PARACHUTE DROP — first-person skydiving: jump, fly the rings, pull on time, land on the bullseye.
import * as THREE from 'three';
import { GameAudio } from './audio.js';
import { Leaderboard, cleanName } from './leaderboard.js';

// ======================= Save =======================
const SAVE_KEY = 'parachute-drop-v1';
const save = (() => { try { return { best: 0, sfx: true, name: '', pid: '', mode: 'rookie', helped: false, ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch (e) { return { best: 0, sfx: true, name: '', pid: '', mode: 'rookie', helped: false }; } })();
if (!save.pid) save.pid = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).slice(0, 36);
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } };
persist();
const leaderboard = new Leaderboard(save.pid);

const MODES = [
  { id: 'rookie', name: 'Rookie', ringR: 14, wobble: 14, wind: 2, gust: 0.15, mult: 1, desc: 'Big rings and a light breeze. Learn to fly.' },
  { id: 'pro', name: 'Pro', ringR: 10, wobble: 30, wind: 4.5, gust: 0.25, mult: 1.5, desc: 'Tighter rings and a steady crosswind.' },
  { id: 'dare', name: 'Daredevil', ringR: 7, wobble: 46, wind: 7, gust: 0.45, mult: 2, desc: 'Tiny rings, gusty wind and nowhere to hide.' },
];
const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];
const EXIT_ALT = 2200, RING_N = 12, RING_TOP = 2040, RING_STEP = 128;
const PULL_HI = 550, PULL_LO = 300, PULL_BEST_HI = 450, PULL_BEST_LO = 350, AAD_ALT = 230, PULL_MAX = 950;

// ======================= Renderer =======================
const canvas = document.getElementById('game');
const LOW = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LOW ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const HAZE = new THREE.Color(0xb9d3ea);
scene.fog = new THREE.Fog(HAZE, 2600, 16000);
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 40000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x1f63c6) }, mid: { value: new THREE.Color(0x7fb4ea) }, hor: { value: HAZE }, sunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 sunDir; varying vec3 vP;
    void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mix(hor, mid, smoothstep(0.0, 0.18, h)), top, smoothstep(0.18, 0.9, h)) : hor;
    float s = max(dot(vP, sunDir), 0.0); c += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25);
    gl_FragColor = vec4(c, 1.0); }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), skyMat);
scene.add(sky);
scene.add(new THREE.HemisphereLight(0xdcebff, 0x5d6b45, 1.35));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
sun.position.set(0.45, 0.55, -0.7).multiplyScalar(1000);
scene.add(sun);

// ======================= Helpers =======================
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });

// ======================= World =======================
const R = rng(20261202);
const WORLD = 12000;                              // size of the detailed terrain texture (m)
const forests = [], villages = [];
for (let i = 0; i < 70; i++) {
  const a = R() * Math.PI * 2, d = 500 + R() * 5000;
  forests.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r: 80 + R() * 260 });
}
for (let i = 0; i < 26; i++) {
  const a = R() * Math.PI * 2, d = 900 + R() * 5000;
  villages.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r: 60 + R() * 120 });
}
const RIVER = []; for (let i = 0; i <= 60; i++) { const t = i / 60; RIVER.push([-6000 + t * 12000, 1400 + Math.sin(t * 7) * 700 + Math.sin(t * 17) * 160]); }
const RUNWAY = { x: 190, z: 0, w: 30, l: 900 };

// big terrain texture: patchwork fields, forests, villages, roads, river, the airfield
const terrainTex = canvasTex(2048, 2048, (g, W) => {
  const k = W / WORLD, X = (x) => (x + WORLD / 2) * k, Z = (z) => (z + WORLD / 2) * k;
  g.fillStyle = '#7d9a55'; g.fillRect(0, 0, W, W);
  const crops = ['#8fae5a', '#a8b96a', '#6f9447', '#c9b56b', '#b8a25a', '#7fa456', '#9cb562', '#d3c486', '#8c7d4e', '#5f8a42', '#aac27a'];
  const rr = rng(77);
  g.save(); g.translate(W / 2, W / 2); g.rotate(0.12);
  for (let y = -W * 0.75; y < W * 0.75;) {
    const rowH = (120 + rr() * 260) * k;
    for (let x = -W * 0.75; x < W * 0.75;) {
      const fw = (140 + rr() * 380) * k;
      g.fillStyle = crops[Math.floor(rr() * crops.length)];
      g.fillRect(x + 1, y + 1, fw - 2, rowH - 2);
      // furrows
      g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 1;
      if (rr() < 0.6) for (let f = 2; f < fw - 2; f += 3) { g.beginPath(); g.moveTo(x + f, y + 1); g.lineTo(x + f, y + rowH - 1); g.stroke(); }
      x += fw;
    }
    // farm track between rows
    g.fillStyle = '#c4b58c'; g.fillRect(-W, y - 1, W * 2, 2);
    y += rowH;
  }
  g.restore();
  // forests
  for (const f of forests) {
    for (let i = 0; i < 40; i++) {
      const a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * f.r;
      g.fillStyle = rr() < 0.5 ? '#2f5a2a' : '#3b6a31';
      g.beginPath(); g.arc(X(f.x + Math.cos(a) * d), Z(f.z + Math.sin(a) * d), (20 + rr() * 40) * k, 0, Math.PI * 2); g.fill();
    }
  }
  // river
  g.strokeStyle = '#4d7ea8'; g.lineWidth = 34 * k; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); RIVER.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.stroke();
  g.strokeStyle = 'rgba(160,200,230,0.5)'; g.lineWidth = 10 * k; g.stroke();
  // roads
  g.strokeStyle = '#6b6a66'; g.lineWidth = 9 * k;
  const roads = [[[-6000, -420], [6000, -220]], [[-640, -6000], [-560, 6000]], [[1500, -6000], [2600, 6000]], [[-6000, 3200], [6000, 2600]], [[-6000, -2900], [6000, -3600]]];
  for (const [[ax, az], [bx, bz]] of roads) { g.beginPath(); g.moveTo(X(ax), Z(az)); g.lineTo(X(bx), Z(bz)); g.stroke(); }
  // villages
  for (const v of villages) {
    for (let i = 0; i < 45; i++) {
      const a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * v.r;
      g.fillStyle = ['#b45a46', '#c9c2b5', '#9a5240', '#d8d0c0'][Math.floor(rr() * 4)];
      g.fillRect(X(v.x + Math.cos(a) * d), Z(v.z + Math.sin(a) * d), (8 + rr() * 10) * k, (8 + rr() * 10) * k);
    }
  }
  // the airfield clearing
  g.fillStyle = '#7fa553'; g.beginPath(); g.arc(X(0), Z(0), 420 * k, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#5d5f63'; g.fillRect(X(RUNWAY.x - RUNWAY.w / 2), Z(-RUNWAY.l / 2), RUNWAY.w * k, RUNWAY.l * k);
});
terrainTex.wrapS = terrainTex.wrapT = THREE.ClampToEdgeWrapping;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD), new THREE.MeshLambertMaterial({ map: terrainTex }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const farGround = new THREE.Mesh(new THREE.RingGeometry(WORLD * 0.48, 60000, 64, 1), lam(0x7a9654));
farGround.rotation.x = -Math.PI / 2; farGround.position.y = -0.5;
scene.add(farGround);

// detailed landing area: grass, runway markings, the bullseye
const PATCH = 900;
const patchTex = canvasTex(2048, 2048, (g, W) => {
  const k = W / PATCH, X = (x) => (x + PATCH / 2) * k, Z = (z) => (z + PATCH / 2) * k;
  // mowed grass stripes
  for (let i = 0; i < 60; i++) { g.fillStyle = i % 2 ? '#78a44f' : '#6f9a48'; g.fillRect(0, i * W / 60, W, W / 60 + 1); }
  const rr = rng(5);
  for (let i = 0; i < 9000; i++) { const v = rr(); g.fillStyle = v < 0.5 ? 'rgba(40,70,25,0.18)' : 'rgba(180,200,120,0.15)'; g.fillRect(rr() * W, rr() * W, 2, 2); }
  // fade the edge into the big terrain

  // runway with markings
  const rx = X(RUNWAY.x - RUNWAY.w / 2), rw = RUNWAY.w * k;
  g.fillStyle = '#55575b'; g.fillRect(rx, Z(-RUNWAY.l / 2), rw, RUNWAY.l * k);
  g.fillStyle = '#f2f2f2';
  for (let z = -RUNWAY.l / 2 + 40; z < RUNWAY.l / 2 - 40; z += 30) g.fillRect(X(RUNWAY.x - 0.5), Z(z), 1 * k, 15 * k);
  for (const end of [-1, 1]) for (let i = 0; i < 8; i++) g.fillRect(rx + (2 + i * 3.4) * k, Z(end * (RUNWAY.l / 2 - 8)) - 12 * k * (end > 0 ? 1 : 0), 1.8 * k, 12 * k);
  g.fillStyle = '#55575b'; g.fillRect(X(70), Z(-120), (RUNWAY.x - 85) * k, 14 * k);           // taxiway
  g.fillRect(X(30), Z(-170), 60 * k, 70 * k);                                                  // apron
  // spectator path
  g.strokeStyle = '#c9b98a'; g.lineWidth = 3 * k; g.beginPath(); g.moveTo(X(60), Z(-135)); g.quadraticCurveTo(X(10), Z(-90), X(-50), Z(-70)); g.stroke();
  // bullseye: pea-gravel centre and painted rings
  const ring = (r, c) => { g.fillStyle = c; g.beginPath(); g.arc(X(0), Z(0), r * k, 0, Math.PI * 2); g.fill(); };
  ring(50, '#f4f4f0'); ring(48.5, '#7aa651'); ring(25.5, '#f4f4f0'); ring(24, '#e8452f'); ring(10.5, '#f4f4f0'); ring(9.2, '#d8b67a');
  for (let i = 0; i < 1600; i++) { const a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * 9; g.fillStyle = rr() < 0.5 ? '#bf9b62' : '#e6cf9c'; g.fillRect(X(Math.cos(a) * d), Z(Math.sin(a) * d), 2, 2); }
  ring(2.2, '#ffffff'); ring(1.6, '#e8452f'); ring(0.6, '#ffffff');
  g.fillStyle = '#ffffff'; g.font = `bold ${7 * k}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('10', X(0), Z(-17)); g.fillText('25', X(0), Z(-37)); g.fillText('50', X(0), Z(-55));
  // fade the edge out so it blends into the big terrain
  g.globalCompositeOperation = 'destination-in';
  const grd = g.createRadialGradient(W / 2, W / 2, W * 0.34, W / 2, W / 2, W * 0.5);
  grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, W, W);
  g.globalCompositeOperation = 'source-over';
});
const patch = new THREE.Mesh(new THREE.PlaneGeometry(PATCH, PATCH), new THREE.MeshLambertMaterial({ map: patchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
patch.rotation.x = -Math.PI / 2; patch.position.y = 0.02;
scene.add(patch);

// trees (instanced) in the forests and scattered along fields
{
  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5).translate(0, 1.5, 0);
  const crown = new THREE.ConeGeometry(2.4, 7, 7).translate(0, 6, 0);
  const round = new THREE.IcosahedronGeometry(3, 0).translate(0, 5, 0);
  const pts = [];
  for (const f of forests) {
    const n = Math.round(f.r * 0.5);
    for (let i = 0; i < n; i++) { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * f.r; pts.push([f.x + Math.cos(a) * d, f.z + Math.sin(a) * d]); }
  }
  for (let i = 0; i < 900; i++) {
    const a = R() * Math.PI * 2, d = 440 + R() * 2600;
    pts.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  const N = pts.length;
  const tr = new THREE.InstancedMesh(trunk, lam(0x5a4030), N);
  const cr = new THREE.InstancedMesh(crown, lam(0x2f5d2c), Math.ceil(N / 2));
  const rd = new THREE.InstancedMesh(round, lam(0x4b7a35, { flatShading: true }), Math.ceil(N / 2));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  let a = 0, b = 0;
  const col = new THREE.Color();
  pts.forEach(([x, z], i) => {
    const sc = 0.7 + R() * 0.8;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 6.28);
    m4.compose(v.set(x, 0, z), q, s.set(sc, sc * (0.8 + R() * 0.5), sc));
    tr.setMatrixAt(i, m4);
    if (i % 2) { cr.setMatrixAt(a, m4); cr.setColorAt(a, col.setHSL(0.3 + R() * 0.05, 0.45, 0.2 + R() * 0.08)); a++; }
    else { rd.setMatrixAt(b, m4); rd.setColorAt(b, col.setHSL(0.24 + R() * 0.07, 0.45, 0.25 + R() * 0.1)); b++; }
  });
  cr.count = a; rd.count = b;
  scene.add(tr, cr, rd);
}
// village houses
{
  const wall = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const roof = new THREE.ConeGeometry(0.75, 0.6, 4).rotateY(Math.PI / 4).translate(0, 1.3, 0);
  const list = [];
  for (const vl of villages) for (let i = 0; i < 40; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * vl.r; list.push([vl.x + Math.cos(a) * d, vl.z + Math.sin(a) * d]); }
  const wm = new THREE.InstancedMesh(wall, lam(0xffffff), list.length), rm = new THREE.InstancedMesh(roof, lam(0xffffff), list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  list.forEach(([x, z], i) => {
    const w = 7 + R() * 8, h = 4 + R() * 6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 6.28);
    m4.compose(v.set(x, 0, z), q, s.set(w, h, w * (0.7 + R() * 0.5)));
    wm.setMatrixAt(i, m4); rm.setMatrixAt(i, m4);
    wm.setColorAt(i, c.set(['#e9e2d2', '#d8c9a8', '#f2efe8', '#cdb79a'][i % 4]));
    rm.setColorAt(i, c.set(['#a8483a', '#8c3b30', '#6e6e70', '#b0573c'][i % 4]));
  });
  scene.add(wm, rm);
}
// distant mountains
{
  const geo = new THREE.ConeGeometry(1, 1, 6, 1).translate(0, 0.5, 0);
  const mats = [lam(0x7d8f9e, { flatShading: true }), lam(0x8c9aa6, { flatShading: true })];
  for (let i = 0; i < 46; i++) {
    const a = i / 46 * Math.PI * 2 + R() * 0.1, d = 11000 + R() * 5000, h = 700 + R() * 1700;
    const m = new THREE.Mesh(geo, mats[i % 2]);
    m.position.set(Math.cos(a) * d, -20, Math.sin(a) * d); m.scale.set(h * 1.8, h, h * 1.6); m.rotation.y = R() * 6;
    scene.add(m);
  }
}
// airfield: hangar, parked planes, windsock, flags, spectators
const windsock = new THREE.Group();
const crowd = [];
{
  const hangar = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(40, 9, 28), lam(0xdfe3e6)); body.position.y = 4.5; hangar.add(body);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(20.5, 20.5, 28.4, 24, 1, false, -Math.PI / 2, Math.PI), lam(0x8e9aa3, { side: THREE.DoubleSide }));
  roof.rotation.x = Math.PI / 2; roof.rotation.z = Math.PI / 2; roof.scale.set(1, 1, 0.35); roof.position.y = 9; hangar.add(roof);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(30, 8), lam(0x2c3135)); door.position.set(0, 4, 14.05); hangar.add(door);
  hangar.position.set(60, 0, -210); hangar.rotation.y = -0.3; scene.add(hangar);
  // windsock
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 8, 8), lam(0xdddddd)); pole.position.y = 4; windsock.add(pole);
  const sock = new THREE.Group(); sock.position.y = 7.8; windsock.add(sock);
  for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.55 - i * 0.07, 0.62 - i * 0.07, 0.9, 12, 1, true), lam(i % 2 ? 0xffffff : 0xff6a1a, { side: THREE.DoubleSide })); c.rotation.x = Math.PI / 2; c.position.z = 0.5 + i * 0.9; sock.add(c); }
  windsock.userData.sock = sock;
  windsock.position.set(70, 0, 40); scene.add(windsock);
  // flags around the target
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, f = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4, 6), lam(0xeeeeee)); p.position.y = 2; f.add(p);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), lam([0xff4d3d, 0xffd21f, 0x2a7de1][i % 3], { side: THREE.DoubleSide })); fl.position.set(0.6, 3.5, 0); f.add(fl);
    f.position.set(Math.cos(a) * 56, 0, Math.sin(a) * 56); scene.add(f);
  }
  // spectators behind the rope (instanced)
  const N = 70;
  const bodyG = new THREE.CapsuleGeometry(0.24, 0.9, 3, 6).translate(0, 0.75, 0);
  const headG = new THREE.SphereGeometry(0.17, 8, 6).translate(0, 1.55, 0);
  const bm = new THREE.InstancedMesh(bodyG, lam(0xffffff), N), hm = new THREE.InstancedMesh(headG, lam(0xc68a5c), N);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = -2.2 + (i / N) * 1.4 + (R() - 0.5) * 0.03, d = 64 + R() * 6;
    crowd.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, ph: R() * 6, jump: 0 });
    bm.setColorAt(i, c.setHSL(R(), 0.7, 0.5));
  }
  bm.instanceMatrix.setUsage(THREE.DynamicDrawUsage); hm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(bm, hm);
  crowd.mesh = [bm, hm];
  // rope line
  const rope = new THREE.Mesh(new THREE.TorusGeometry(61, 0.05, 4, 80, 1.5), lam(0xffd21f)); rope.rotation.x = Math.PI / 2; rope.position.y = 0.9; rope.rotation.z = -2.25; scene.add(rope);
}
function updateCrowd(t, cheer) {
  const [bm, hm] = crowd.mesh, m = new THREE.Matrix4();
  crowd.forEach((p, i) => {
    const j = cheer ? Math.max(0, Math.sin(t * 9 + p.ph)) * 0.35 : 0;
    m.makeTranslation(p.x, j, p.z); bm.setMatrixAt(i, m); hm.setMatrixAt(i, m);
  });
  bm.instanceMatrix.needsUpdate = hm.instanceMatrix.needsUpdate = true;
}
updateCrowd(0, false);

// clouds: soft billboards in layers you fall through
const cloudTex = canvasTex(256, 256, (g) => {
  for (let i = 0; i < 22; i++) {
    const x = 60 + Math.random() * 136, y = 80 + Math.random() * 90, r = 30 + Math.random() * 50;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.6, 'rgba(250,252,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }
});
const clouds = [];
const cloudMat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: true, opacity: 0.95 });
function makeClouds(centre) {
  for (const c of clouds) scene.remove(c);
  clouds.length = 0;
  for (let k = 0; k < 26; k++) {
    const a = Math.random() * 6.28, d = Math.random() * 2600;
    const cx = centre.x + Math.cos(a) * d, cz = centre.z + Math.sin(a) * d, cy = 1150 + Math.random() * 450;
    const n = 4 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(cloudMat);
      const sz = 140 + Math.random() * 180;
      s.scale.set(sz, sz * 0.62, 1);
      s.position.set(cx + (Math.random() - 0.5) * 220, cy + (Math.random() - 0.5) * 50, cz + (Math.random() - 0.5) * 220);
      s.userData.r = sz * 0.36;
      scene.add(s); clouds.push(s);
    }
  }
}

// ======================= Plane =======================
function buildPlane() {
  const g = new THREE.Group();
  const white = lam(0xf2f4f6), blue = lam(0x1d5fbf), dark = lam(0x2a2f35), glass = new THREE.MeshPhongMaterial({ color: 0x223344, shininess: 90, specular: 0x99aabb });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  add(new THREE.BoxGeometry(2.3, 2.3, 9), white, 0, 0, 0);
  const nose = add(new THREE.CylinderGeometry(0.6, 1.4, 2.4, 10), white, 0, -0.2, 5.6); nose.rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(1.9, 0.7, 0.6), glass, 0, 0.6, 5.0);
  for (const sx of [-1, 1]) for (const [z0, z1] of (sx < 0 ? [[-4.5, -2.8], [-1.2, 4.5]] : [[-4.5, 4.5]])) add(new THREE.BoxGeometry(0.02, 0.35, z1 - z0), blue, sx * 1.165, -0.35, (z0 + z1) / 2);
  const tailcone = add(new THREE.BoxGeometry(2.0, 1.4, 4.5), white, 0, 0.45, -6.6); tailcone.rotation.x = -0.12;
  add(new THREE.BoxGeometry(19.8, 0.32, 2.0), white, 0, 1.25, 0.8);          // high wing
  add(new THREE.BoxGeometry(6.2, 0.2, 1.4), white, 0, 1.1, -8.5);             // tailplane
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.18, 2.2, 1.6), blue, sx * 3.0, 2.1, -8.6);     // twin fins
    const nac = add(new THREE.CylinderGeometry(0.42, 0.5, 2.6, 10), white, sx * 2.9, 1.05, 1.7); nac.rotation.x = Math.PI / 2;
    const prop = add(new THREE.CircleGeometry(1.35, 20), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }), sx * 2.9, 1.05, 3.05);
    prop.userData.prop = true;
    const strut = add(new THREE.BoxGeometry(0.12, 1.6, 0.25), dark, sx * 1.7, 0.4, 0.7); strut.rotation.z = sx * 0.6;
  }
  for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 10).rotateZ(Math.PI / 2), dark, sx * 1.3, -1.45, 1.2);
  // the open jump door on the right (-x) side, and the interior seen from inside
  const inner = lam(0x3d4248, { side: THREE.DoubleSide }), floor = lam(0x2a2d31);
  const wallX = -1.12, dz0 = -2.75, dz1 = -1.25, dy0 = -0.85, dy1 = 0.8;
  add(new THREE.BoxGeometry(0.06, 2.2, dz0 + 4.5), inner, wallX, 0, (-4.5 + dz0) / 2);
  add(new THREE.BoxGeometry(0.06, 2.2, 4.5 - dz1), inner, wallX, 0, (dz1 + 4.5) / 2);
  add(new THREE.BoxGeometry(0.06, 1.1 - dy1, dz1 - dz0), inner, wallX, (dy1 + 1.1) / 2, (dz0 + dz1) / 2);
  add(new THREE.BoxGeometry(0.06, dy0 + 1.1, dz1 - dz0), inner, wallX, (-1.1 + dy0) / 2, (dz0 + dz1) / 2);
  add(new THREE.BoxGeometry(0.12, 0.1, dz1 - dz0 + 0.2), lam(0xffd21f), wallX, dy0, (dz0 + dz1) / 2);     // yellow door sill
  const opening = add(new THREE.PlaneGeometry(dz1 - dz0, dy1 - dy0), dark, wallX - 0.02, 0, (dz0 + dz1) / 2); opening.rotation.y = Math.PI / 2; opening.visible = false;
  add(new THREE.BoxGeometry(2.2, 0.05, 9), floor, 0, -1.08, 0);
  add(new THREE.BoxGeometry(2.2, 0.05, 9), inner, 0, 1.08, 0);
  add(new THREE.BoxGeometry(0.06, 2.2, 9), inner, 1.1, 0, 0);
  // bench & light
  add(new THREE.BoxGeometry(0.5, 0.45, 6), lam(0x4a5a2a), 0.75, -0.8, -0.5);
  const lightBox = add(new THREE.BoxGeometry(0.06, 0.25, 0.5), new THREE.MeshBasicMaterial({ color: 0xff2a1a }), wallX + 0.05, 0.95, (dz0 + dz1) / 2);
  g.userData.light = lightBox;
  g.userData.props = g.children.filter((o) => o.userData.prop);
  return g;
}
const plane = buildPlane();
scene.add(plane);

// ======================= Jumper: hands, canopy, body =======================
const SUIT = 0xff5a1f, GLOVE = 0x1a1a1a;
const hands = new THREE.Group();
camera.add(hands);
function arm(side) {
  const g = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.42, 8).rotateX(Math.PI / 2), lam(SUIT)); sleeve.position.z = 0.24; g.add(sleeve);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8).rotateX(Math.PI / 2), lam(0x1d1d1d)); stripe.position.z = 0.1; g.add(stripe);
  const glove = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.15), lam(GLOVE)); glove.position.z = -0.05; g.add(glove);
  const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.09), lam(GLOVE)); fingers.position.set(0, 0.0, -0.15); fingers.rotation.x = -0.3; g.add(fingers);
  if (side < 0) {      // wrist altimeter on the left hand
    const alt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.025, 16), lam(0x111111)); alt.position.set(0, 0.04, 0.05); g.add(alt);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.038, 16), new THREE.MeshBasicMaterial({ color: 0xeaf2e0 })); face.rotation.x = -Math.PI / 2; face.position.set(0, 0.054, 0.05); g.add(face);
  }
  // toggle handle (shown under canopy)
  const tog = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.04), lam(0xffd21f)); tog.position.set(0, 0.06, -0.08); g.add(tog);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 3, 4).translate(0, 1.5, 0), lam(0xeeeeee)); hands.add(line);
  g.userData.canopyParts = [tog, line]; g.userData.line = line;
  return g;
}
const armL = arm(-1), armR = arm(1);
hands.add(armL, armR);
hands.visible = false;

function buildCanopy(colors) {
  const g = new THREE.Group();
  const cells = 9, span = 9.6, cellW = span / cells;
  const mats = colors.map((c) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }));
  const geo = new THREE.BoxGeometry(cellW * 0.98, 0.75, 3.4);
  const anchors = [];
  for (let i = 0; i < cells; i++) {
    const t = (i - (cells - 1) / 2) / ((cells - 1) / 2);      // -1..1
    const a = t * 0.55;
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    m.position.set(Math.sin(a) * 8.5, Math.cos(a) * 8.5 - 8.5, 0);
    m.rotation.z = -a;
    g.add(m);
    anchors.push(new THREE.Vector3(m.position.x, m.position.y - 0.38, 1.4), new THREE.Vector3(m.position.x, m.position.y - 0.38, -1.4));
  }
  // suspension lines down to the jumper (local origin is 7.2 m above the harness)
  const pos = [];
  for (const p of anchors) pos.push(p.x, p.y, p.z, Math.sign(p.x) * 0.22, -7.0, 0);
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), new THREE.LineBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.8 }));
  g.add(lines);
  return g;
}
const mainCanopy = buildCanopy([0xffd21f, 0x1d5fbf, 0xffd21f, 0xff4d3d, 0xffffff, 0xff4d3d, 0xffd21f, 0x1d5fbf, 0xffd21f]);
const reserveCanopy = buildCanopy([0xf2f2f2, 0xd8d8d8]);
mainCanopy.visible = reserveCanopy.visible = false;
scene.add(mainCanopy, reserveCanopy);
// body for the third-person landing shot
const body = new THREE.Group();
{
  const s = lam(SUIT), dark = lam(0x1d1d1d);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 4, 8), s); torso.position.y = 1.15; body.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), lam(0xc68a5c)); head.position.y = 1.68; body.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.8), lam(0x111111)); helmet.position.y = 1.7; body.add(helmet);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.6, 3, 6), s); leg.position.set(sx * 0.12, 0.45, 0); body.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.26), dark); shoe.position.set(sx * 0.12, 0.04, 0.05); body.add(shoe);
    const armM = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.5, 3, 6), s); armM.position.set(sx * 0.32, 1.25, 0); armM.rotation.z = sx * 2.6; body.add(armM);
  }
  const rig = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, 0.2), dark); rig.position.set(0, 1.2, -0.22); body.add(rig);
  body.visible = false; scene.add(body);
}

// air particles that streak past in free fall
const AIR_N = 160;
const airMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }), AIR_N);
airMesh.frustumCulled = false; scene.add(airMesh);
const airPts = Array.from({ length: AIR_N }, () => new THREE.Vector3((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60));

// rings
const rings = [];
const ringMats = {
  next: new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.95 }),
  ahead: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
  hit: new THREE.MeshBasicMaterial({ color: 0x2bd36b, transparent: true, opacity: 0.55 }),
  miss: new THREE.MeshBasicMaterial({ color: 0xff4d3d, transparent: true, opacity: 0.45 }),
};
const discMat = new THREE.MeshBasicMaterial({ color: 0xffe680, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
function clearRings() { for (const r of rings) scene.remove(r.mesh); rings.length = 0; }

// ======================= DOM & audio =======================
const $ = (id) => document.getElementById(id);
const screens = ['menu', 'hud', 'pause', 'over', 'nameScreen', 'board', 'help'];
const show = (...ids) => { for (const s of screens) $(s).classList.toggle('hidden', !ids.includes(s)); };
const audio = new GameAudio();
audio.sfxOn = save.sfx;
let subT, msgT;
audio.onSub = (text, ms = 3000) => { if (!text) return; const el = $('sub'); el.textContent = text; el.classList.remove('hidden'); clearTimeout(subT); subT = setTimeout(() => el.classList.add('hidden'), ms); };
function message(html, cls = '', ms = 2200) { const el = $('msg'); el.innerHTML = html; el.className = `msg ${cls}`; clearTimeout(msgT); if (ms) msgT = setTimeout(() => el.classList.add('hidden'), ms); }
function hideMsg() { $('msg').classList.add('hidden'); }
function pop(text, cls = '') { const el = document.createElement('div'); el.className = `pop ${cls}`; el.textContent = text; $('pops').appendChild(el); setTimeout(() => el.remove(), 1150); }
const esc = (s) => { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; };

// ======================= Game state =======================
const G = { state: 'menu', phase: 'menu', t: 0, mode: null, score: 0, ringsHit: 0, streak: 0, bestStreak: 0, perfect: 0, nextRing: 0, wind: new THREE.Vector2(), look: { yaw: 0, pitch: 0, drag: false }, cheer: 0 };
const J = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), heading: 0, pitch: -1, roll: 0, sink: 0, fwd: 0, flareE: 1, flare: 0, reserve: false, pullAlt: 0, openT: 0 };
const P = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), yaw: 0, speed: 46 };
const input = { x: 0, y: 0, keys: new Set(), joyX: 0, joyY: 0, action: false };
let camYaw = 0, camPitch = 0, camRoll = 0, shake = 0;

function startJump() {
  const m = modeById(save.mode);
  G.mode = m; G.state = 'play'; G.phase = 'plane'; G.t = 0;
  G.score = 0; G.ringsHit = 0; G.streak = 0; G.bestStreak = 0; G.perfect = 0; G.nextRing = 0; G.cheer = 0;
  G.pullScore = 0; G.landScore = 0; G.distScore = 0; G.ringScore = 0; G.said = new Set();
  J.reserve = false; J.flareE = 1; J.flare = 0; J.pullAlt = 0;
  // wind
  const wa = Math.random() * Math.PI * 2;
  G.windBase = new THREE.Vector2(Math.cos(wa), Math.sin(wa)).multiplyScalar(m.wind);
  G.wind.copy(G.windBase);
  // jump run: the plane flies over a start point ~650 m from the target; rings lead towards the target
  const sa = Math.random() * Math.PI * 2;
  const S0 = new THREE.Vector3(Math.cos(sa) * 680, 0, Math.sin(sa) * 680);
  const toT = new THREE.Vector3(-S0.x, 0, -S0.z).normalize();
  const side = new THREE.Vector3(toT.z, 0, -toT.x);
  const end = toT.clone().multiplyScalar(-240);                   // the course ends 240 m before the target
  P.dir.copy(toT); P.yaw = Math.atan2(toT.x, toT.z);
  P.start = S0.clone().addScaledVector(toT, -46 * 5.5 - 70).setY(EXIT_ALT);
  P.pos.copy(P.start);
  // rings
  clearRings();
  const ph = Math.random() * 6;
  for (let i = 0; i < RING_N; i++) {
    const t = (i + 0.4) / RING_N;
    const p = S0.clone().lerp(end, t).addScaledVector(side, Math.sin(t * 5.5 + ph) * m.wobble * Math.min(1, t * 3));
    p.y = RING_TOP - i * RING_STEP;
    const r = m.ringR;
    const mesh = new THREE.Group();
    const tor = new THREE.Mesh(new THREE.TorusGeometry(r, 0.55 + r * 0.035, 10, 48), ringMats.ahead); tor.rotation.x = Math.PI / 2; mesh.add(tor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 40), discMat); disc.rotation.x = -Math.PI / 2; mesh.add(disc);
    mesh.position.copy(p); scene.add(mesh);
    rings.push({ pos: p, r, mesh, tor, state: 'ahead' });
  }
  rings[0].tor.material = ringMats.next;
  makeClouds(S0);
  // player inside the plane
  mainCanopy.visible = reserveCanopy.visible = false; body.visible = false;
  hands.visible = false;
  G.look.yaw = 0; G.look.pitch = 0;
  show('hud'); hideMsg();
  $('light').classList.remove('hidden', 'go'); $('lightText').textContent = 'STAND BY';
  setAction('JUMP', '');
  audio.init();
  audio.preload(['green', 'push', 'rings', 'pull', 'low', 'open', 'flare', 'bullseye', 'good', 'hard', 'aad', 'wide']);
  updateHud(true);
}
function setAction(text, cls) { const b = $('btnAction'); b.textContent = text; b.className = `action ${cls}`; b.classList.remove('hidden'); }

function jump() {
  if (G.phase !== 'plane' || G.t < 3) return;
  G.phase = 'free'; G.ft = 0;
  plane.updateMatrixWorld();
  const right = new THREE.Vector3(-Math.cos(P.yaw), 0, Math.sin(P.yaw));
  J.pos.copy(new THREE.Vector3(-1.6, -0.3, -2).applyMatrix4(plane.matrixWorld));
  J.vel.copy(P.dir).multiplyScalar(P.speed).addScaledVector(right, 3);
  J.heading = P.yaw; J.pitch = -0.4; J.roll = 0;
  $('light').classList.add('hidden');
  hands.visible = true;
  setAction('PULL', '');
  message('Fly through the rings! 🟡', 'good', 2200);
  setTimeout(() => { if (G.phase === 'free') audio.say('rings'); }, 1500);
}
function pull(auto = false) {
  if (G.phase !== 'free') return;
  const alt = J.pos.y;
  if (!auto && alt > PULL_MAX) { message(`Too high to pull — wait for ${PULL_HI} m`, 'bad', 1500); return; }
  G.phase = 'opening'; J.openT = 0; J.pullAlt = alt; J.reserve = auto;
  const can = auto ? reserveCanopy : mainCanopy;
  can.visible = true; can.scale.setScalar(0.05);
  audio.pull();
  shake = 1;
  let pts = 0, txt;
  if (auto) { pts = -300; txt = 'AAD FIRED — RESERVE OUT'; audio.say('aad'); }
  else if (alt <= PULL_BEST_HI && alt >= PULL_BEST_LO) { pts = 300; txt = 'PERFECT PULL'; }
  else if (alt <= PULL_HI && alt >= PULL_LO) { pts = 180; txt = 'GOOD PULL'; }
  else if (alt > PULL_HI) { pts = 60; txt = 'HIGH PULL'; }
  else { pts = 40; txt = 'LOW PULL!'; }
  G.pullScore = Math.round(pts * G.mode.mult);
  G.score += G.pullScore;
  pop(`${txt} ${G.pullScore >= 0 ? '+' : ''}${G.pullScore}`, pts < 100 ? 'red' : 'green');
  hideMsg();
  setAction('FLARE', 'flare');
}

// ======================= Update =======================
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
function axis() {
  const k = input.keys;
  let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  x = Math.max(-1, Math.min(1, x + input.joyX)); y = Math.max(-1, Math.min(1, y + input.joyY));
  return { x, y };
}
function update(dt) {
  G.t += dt;
  const m = G.mode;
  // gusty wind
  const gst = 1 + Math.sin(G.t * 0.37) * m.gust + Math.sin(G.t * 1.3 + 1) * m.gust * 0.5;
  G.wind.copy(G.windBase).multiplyScalar(gst).rotateAround(new THREE.Vector2(), Math.sin(G.t * 0.11) * m.gust * 0.6);
  // the plane keeps flying
  P.pos.addScaledVector(P.dir, P.speed * dt);
  P.pos.y = EXIT_ALT + Math.sin(G.t * 0.7) * 0.6;
  plane.position.copy(P.pos); plane.rotation.set(Math.sin(G.t * 0.9) * 0.012, P.yaw, Math.sin(G.t * 0.6) * 0.02, 'YXZ');
  for (const p of plane.userData.props) p.rotation.z += dt * 60;
  const { x: ix, y: iy } = axis();

  if (G.phase === 'plane') {
    if (G.t >= 3 && !G.green) { G.green = true; $('light').classList.add('go'); $('lightText').textContent = 'GREEN LIGHT — JUMP!'; plane.userData.light.material.color.set(0x2bff6a); setAction('JUMP', 'go pulse'); audio.say('green'); }
    if (G.t < 3) { G.green = false; plane.userData.light.material.color.set(0xff2a1a); }
    if (G.t > 10.5) { audio.say('push'); jump(); }
    audio.update(P.speed, 'plane');
    return;
  }
  audio.engineFade(plane.position.distanceTo(J.pos));
  const windV = tmp2.set(G.wind.x, 0, G.wind.y);
  if (G.phase === 'free') {
    G.ft += dt;
    J.heading -= ix * 1.6 * dt;
    J.roll += (ix * 0.35 - J.roll) * Math.min(1, dt * 4);
    const pitchT = -1.08 - Math.max(0, iy) * 0.3 + Math.max(0, -iy) * 0.25;
    J.pitch += (pitchT - J.pitch) * Math.min(1, dt * (G.ft < 2 ? 1.2 : 3));
    const vyT = 53 + Math.max(0, iy) * 20 - Math.max(0, -iy) * 11;
    const vy = -J.vel.y;
    J.vel.y -= 9.81 * (1 - (vy / vyT) * Math.abs(vy / vyT)) * dt;
    // horizontal: tracking forward when diving, slight side-slide when turning, drift with the air mass
    const fwd = 5 + Math.max(0, iy) * 23;
    const hx = Math.sin(J.heading), hz = Math.cos(J.heading);
    const tx = hx * fwd + hz * ix * -6 + windV.x * 0.6, tz = hz * fwd - hx * ix * -6 + windV.z * 0.6;
    const k = Math.min(1, dt * 0.9);
    J.vel.x += (tx - J.vel.x) * k; J.vel.z += (tz - J.vel.z) * k;
    const prevY = J.pos.y;
    J.pos.addScaledVector(J.vel, dt);
    // ring check: crossed the ring's height this frame?
    for (let i = G.nextRing; i < rings.length; i++) {
      const r = rings[i];
      if (prevY >= r.pos.y && J.pos.y < r.pos.y) {
        const f = (prevY - r.pos.y) / (prevY - J.pos.y || 1);
        const cx = J.pos.x - J.vel.x * dt * (1 - f), cz = J.pos.z - J.vel.z * dt * (1 - f);
        const d = Math.hypot(cx - r.pos.x, cz - r.pos.z);
        if (d <= r.r) ringHit(i, d / r.r); else ringMiss(i);
      }
    }
    const alt = J.pos.y;
    if (alt < PULL_HI + 30 && !G.said.has('pull')) { G.said.add('pull'); audio.say('pull'); audio.beep('warn'); message('PULL NOW! <small>(Space / PULL)</small>', 'pulse', 0); setAction('PULL', 'pulse'); }
    if (alt < PULL_LO && !G.said.has('low')) { G.said.add('low'); audio.say('low'); audio.beep('pull'); message('TOO LOW — PULL!!', 'bad pulse', 0); }
    if (alt < 900 && !G.said.has('b900')) { G.said.add('b900'); audio.beep('tick'); }
    if (alt < AAD_ALT) pull(true);
    audio.update(J.vel.length(), 'free');
  } else if (G.phase === 'opening' || G.phase === 'canopy') {
    const opening = G.phase === 'opening';
    if (opening) {
      J.openT += dt;
      const f = Math.min(1, J.openT / 2.4);
      const can = J.reserve ? reserveCanopy : mainCanopy;
      can.scale.set(0.15 + 0.85 * Math.min(1, f * 1.6), 0.15 + 0.85 * f, 0.4 + 0.6 * f);
      if (J.openT > 2.4) { G.phase = 'canopy'; if (!J.reserve) audio.say('open'); message('Canopy open! Steer to the 🎯', 'good', 2500); }
    }
    // canopy flight
    const maxFwd = J.reserve ? 8 : 11.5, sinkBase = J.reserve ? 7.2 : 6.4;
    const front = Math.max(0, iy), brake = Math.max(0, -iy) || (input.action ? 1 : 0);
    J.flare += ((brake && J.flareE > 0.08 ? 1 : 0) - J.flare) * Math.min(1, dt * 5);
    // braking high up is free; the real flare near the ground only lasts a few seconds
    if (brake && J.pos.y < 25) J.flareE = Math.max(0, J.flareE - dt * 0.19); else if (!brake) J.flareE = Math.min(1, J.flareE + dt * 0.25);
    const turn = Math.abs(ix);
    let fwd = maxFwd + front * 4 - J.flare * maxFwd * 0.7;
    let sink = sinkBase + front * 3 + turn * 2.2 - J.flare * sinkBase * 0.72;
    if (brake && J.flareE < 0.08) sink += 2.5;          // stalled: held the flare too long
    J.heading -= ix * (J.reserve ? 0.4 : 0.75) * dt;
    J.roll += (ix * 0.25 - J.roll) * Math.min(1, dt * 3);
    J.pitch += ((-0.42 + J.flare * 0.12 - front * 0.12) - J.pitch) * Math.min(1, dt * 2);
    const hx = Math.sin(J.heading), hz = Math.cos(J.heading);
    const tvx = hx * fwd + windV.x, tvz = hz * fwd + windV.z;
    const kk = Math.min(1, dt * (opening ? 1.6 : 1.4));
    J.vel.x += (tvx - J.vel.x) * kk; J.vel.z += (tvz - J.vel.z) * kk;
    J.vel.y += (-sink - J.vel.y) * Math.min(1, dt * (opening ? 2.2 : J.flare > 0.2 ? 4.5 : 1.8));
    J.pos.addScaledVector(J.vel, dt);
    J.sink = -J.vel.y;
    if (J.pos.y < 10.5 && !G.said.has('flare') && !J.reserve) { G.said.add('flare'); audio.say('flare'); message('FLARE! <small>(hold S / FLARE)</small>', 'pulse', 1800); }
    if (J.pos.y <= 0) land();
    audio.update(Math.hypot(J.vel.x, J.vel.z), 'canopy', J.flare);
  } else if (G.phase === 'landed') {
    G.lt += dt;
    // canopy collapses behind the jumper
    const can = J.reserve ? reserveCanopy : mainCanopy;
    can.position.y = Math.max(0.6, can.position.y - dt * 4);
    can.rotation.x = Math.min(1.45, can.rotation.x + dt * 0.8);
    audio.update(0, 'ground');
    if (G.lt > 4.5 && G.state === 'play') finish();
  }
  // canopy follows the jumper
  if (G.phase === 'opening' || G.phase === 'canopy') {
    const can = J.reserve ? reserveCanopy : mainCanopy;
    can.position.copy(J.pos).add(new THREE.Vector3(Math.sin(J.heading) * 1.2, 7.2, Math.cos(J.heading) * 1.2));
    can.rotation.set(-0.12 - J.flare * 0.15, J.heading, -J.roll * 0.6, 'YXZ');
  }
}
function ringHit(i, rel) {
  const r = rings[i];
  r.state = 'hit'; r.tor.material = ringMats.hit;
  G.ringsHit++; G.streak++; G.bestStreak = Math.max(G.bestStreak, G.streak);
  const perfect = rel < 0.3;
  if (perfect) G.perfect++;
  const mult = Math.min(5, 1 + Math.floor((G.streak - 1) / 2));
  const pts = Math.round((100 + (perfect ? 50 : 0)) * mult * G.mode.mult);
  G.score += pts; G.ringScore += pts;
  pop(`${perfect ? 'PERFECT! ' : ''}+${pts}${mult > 1 ? ` ×${mult}` : ''}`, 'green');
  audio.ring(G.streak, perfect);
  G.nextRing = i + 1;
  markNext();
}
function ringMiss(i) {
  const r = rings[i];
  r.state = 'miss'; r.tor.material = ringMats.miss;
  if (G.streak >= 2) pop('STREAK LOST', 'red');
  G.streak = 0;
  audio.miss();
  G.nextRing = i + 1;
  markNext();
}
function markNext() { const n = rings[G.nextRing]; if (n) n.tor.material = ringMats.next; }
function land() {
  J.pos.y = 0;
  G.phase = 'landed'; G.lt = 0;
  const sink = J.sink, ground = Math.hypot(J.vel.x, J.vel.z);
  const impact = sink + Math.max(0, ground - 9) * 0.25;
  let lp, lt, key;
  if (impact < 2.2) { lp = 300; lt = 'TIPTOE LANDING'; key = 'good'; }
  else if (impact < 3.6) { lp = 180; lt = 'SOFT LANDING'; key = 'good'; }
  else if (impact < 5.5) { lp = 60; lt = 'FIRM LANDING'; key = 'hard'; }
  else { lp = -80; lt = 'HARD LANDING — OUCH'; key = 'hard'; }
  const d = Math.hypot(J.pos.x, J.pos.z);
  let dp, dt2;
  if (d <= 2.2) { dp = 1200; dt2 = 'DEAD CENTRE!'; }
  else if (d <= 10) { dp = 800; dt2 = 'BULLSEYE'; }
  else if (d <= 25) { dp = 450; dt2 = 'RED RING'; }
  else if (d <= 50) { dp = 220; dt2 = 'ON TARGET'; }
  else if (d <= 120) { dp = 80; dt2 = 'NEAR MISS'; }
  else { dp = 0; dt2 = 'OFF TARGET'; }
  G.landScore = Math.round(lp * G.mode.mult); G.distScore = Math.round(dp * G.mode.mult);
  G.score += G.landScore + G.distScore;
  G.landDist = d; G.landText = lt; G.distText = dt2; G.impact = impact;
  audio.thud(Math.min(1, impact / 6));
  shake = Math.min(1.2, impact / 4);
  pop(`${dt2} +${G.distScore}`, d <= 25 ? 'green' : d <= 120 ? '' : 'red');
  setTimeout(() => pop(`${lt} ${G.landScore >= 0 ? '+' : ''}${G.landScore}`, lp > 100 ? 'green' : lp > 0 ? '' : 'red'), 700);
  if (d <= 10) { audio.say('bullseye'); audio.cheer(true); G.cheer = 4; }
  else if (d <= 50) { audio.say(key); audio.cheer(false); G.cheer = 2.5; }
  else audio.say(d > 120 ? 'wide' : key);
  hands.visible = false; body.visible = true;
  body.position.set(J.pos.x, 0, J.pos.z); body.rotation.y = J.heading;
  $('btnAction').classList.add('hidden'); hideMsg();
}
function finish() {
  G.state = 'over';
  const max = (RING_N * 150 * 3 + 300 + 1200 + 300) * G.mode.mult;
  const stars = Math.max(1, Math.min(5, Math.round((G.score / max) * 7)));
  $('overTitle').textContent = G.landDist <= 10 ? '🎯 BULLSEYE!' : 'LANDED!';
  $('overStars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
  $('overScore').textContent = Math.max(0, G.score).toLocaleString('en-IN');
  $('overRank').textContent = `${G.mode.name} jump · ×${G.mode.mult} points`;
  const row = (l, v) => `<div class="${v < 0 ? 'neg' : ''}"><span>${l}</span><b>${v >= 0 ? '+' : ''}${v}</b></div>`;
  $('overRows').innerHTML = row(`🟡 Rings ${G.ringsHit}/${RING_N} · best streak ${G.bestStreak} · ${G.perfect} perfect`, G.ringScore)
    + row(`🪂 ${J.reserve ? 'Reserve (AAD fired)' : `Pulled at ${Math.round(J.pullAlt)} m`}`, G.pullScore)
    + row(`🎯 ${G.distText} · ${G.landDist < 100 ? G.landDist.toFixed(1) : Math.round(G.landDist)} m from centre`, G.distScore)
    + row(`🦶 ${G.landText} · ${G.impact.toFixed(1)} m/s`, G.landScore);
  show('over');
  const score = Math.max(0, G.score);
  if (score > save.best) save.best = score;
  persist();
  if (score > 0) {
    leaderboard.submit({ name: save.name || 'Skydiver', score, rides: G.ringsHit, rating: stars, duty: G.mode.name, date: new Date().toISOString() })
      .then((r) => { if (r && r.rank) $('overRank').textContent = `${G.mode.name} jump · #${r.rank} on the ${r.local ? 'device' : 'global'} leaderboard`; });
  }
}

// ======================= Camera =======================
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(dt, t) {
  let yaw, pitch, roll = 0, pos;
  if (G.state === 'menu') {
    // slow fly-by of the drop zone
    const a = t * 0.04;
    camera.position.set(Math.cos(a) * 420, 260 + Math.sin(t * 0.1) * 30, Math.sin(a) * 420);
    camera.lookAt(0, 0, 0);
    sky.position.copy(camera.position);
    return;
  }
  if (G.phase === 'plane') {
    plane.updateMatrixWorld();
    pos = new THREE.Vector3(-0.15, 0.2, -2.0).applyMatrix4(plane.matrixWorld);
    yaw = P.yaw - Math.PI / 2 + Math.PI;           // look out of the right-hand door
    pitch = -0.32;
    camYaw = yaw; camPitch = pitch;
  } else if (G.phase === 'landed') {
    // third-person: swing round to look at the jumper
    const a = J.heading + Math.PI + G.lt * 0.25;
    const target = new THREE.Vector3(J.pos.x, 1.2, J.pos.z);
    const want = new THREE.Vector3(J.pos.x + Math.sin(a) * 7, 2.6, J.pos.z + Math.cos(a) * 7);
    camera.position.lerp(want, Math.min(1, dt * 2));
    camera.lookAt(target);
    sky.position.copy(camera.position);
    return;
  } else {
    pos = J.pos.clone();
    if (G.phase !== 'free') pos.y += 0.1;
    yaw = J.heading + Math.PI;
    pitch = J.pitch;
    roll = -J.roll;
  }
  // smooth turn from the door to the fall direction, plus look-around
  let dy = yaw - camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  camYaw += dy * Math.min(1, dt * (G.phase === 'free' && G.ft < 2 ? 2.5 : 10));
  camPitch += (pitch - camPitch) * Math.min(1, dt * 6);
  camRoll += (roll - camRoll) * Math.min(1, dt * 6);
  if (!G.look.drag) { G.look.yaw *= Math.max(0, 1 - dt * 1.2); if (!G.lookUp) G.look.pitch *= Math.max(0, 1 - dt * 1.2); }
  if (G.lookUp) G.look.pitch += (1.25 - G.look.pitch) * Math.min(1, dt * 4);
  shake = Math.max(0, shake - dt * 1.2);
  const sp = J.vel.length();
  const sh = (G.phase === 'free' ? Math.min(1, sp / 60) * 0.004 : 0) + shake * 0.03;
  camera.position.copy(pos);
  camera.position.x += (Math.random() - 0.5) * sh * 3; camera.position.y += (Math.random() - 0.5) * sh * 3;
  camera.rotation.set(camPitch + G.look.pitch + (Math.random() - 0.5) * sh, camYaw + G.look.yaw + (Math.random() - 0.5) * sh, camRoll);
  sky.position.copy(camera.position);
  // hands pose: arms out in free fall, up on the toggles under canopy
  const can = G.phase === 'canopy' || G.phase === 'opening';
  const { x: ix, y: iy } = axis();
  for (const [armG, sx] of [[armL, -1], [armR, 1]]) {
    for (const o of armG.userData.canopyParts) o.visible = can;
    if (can) {
      const pullDown = J.flare * 0.32 + (sx < 0 ? Math.max(0, -ix) : Math.max(0, ix)) * 0.22;
      armG.position.lerp(tmp.set(sx * 0.44, 0.2 - pullDown, -0.62), Math.min(1, dt * 8));
      armG.rotation.set(1.35 - pullDown * 0.8, sx * -0.35, 0);
      armG.userData.line.position.set(armG.position.x, armG.position.y + 0.06, armG.position.z - 0.08);
    } else {
      const sway = Math.sin(t * 7 + sx) * 0.006;
      armG.position.lerp(tmp.set(sx * 0.62, -0.42 + sway - Math.max(0, iy) * 0.08, -0.62 + Math.max(0, iy) * 0.12), Math.min(1, dt * 6));
      armG.rotation.set(0.45, sx * 0.55, sx * (0.25 + ix * 0.15));
    }
  }
  // screen effects
  const inCloud = clouds.reduce((m, c) => Math.max(m, 1 - c.position.distanceTo(camera.position) / c.userData.r), 0);
  $('cloudFx').style.opacity = Math.min(0.92, Math.max(0, inCloud) * 1.6).toFixed(2);
  $('speedFx').style.opacity = G.phase === 'free' ? Math.min(1, sp / 75).toFixed(2) : '0';
}

// air particles streak along the relative wind
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
function updateAir() {
  const on = G.state === 'play' && (G.phase === 'free' || G.phase === 'canopy' || G.phase === 'opening');
  airMesh.visible = on;
  if (!on) return;
  const v = J.vel, sp = v.length();
  const dir = tmp.copy(v).normalize();
  _q.setFromUnitVectors(_z, dir);
  const len = Math.min(6, 0.3 + sp * 0.07);
  for (let i = 0; i < AIR_N; i++) {
    const p = airPts[i];
    for (const ax of ['x', 'y', 'z']) {
      const d = p[ax] - camera.position[ax];
      if (d > 30) p[ax] -= 60; else if (d < -30) p[ax] += 60;
    }
    _m4.compose(p, _q, _s.set(1, 1, len));
    airMesh.setMatrixAt(i, _m4);
  }
  airMesh.instanceMatrix.needsUpdate = true;
  airMesh.material.opacity = G.phase === 'free' ? 0.32 : 0.12;
}

// ======================= HUD =======================
const alti = $('alti'), ag = alti.getContext('2d'), radar = $('radar'), rg = radar.getContext('2d');
function fit(c) { const d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return [w, h, g]; }
function drawAlti() {
  const [W, H, g] = fit(alti);
  if (!W) return;
  const cx = W / 2, cy = H / 2, R0 = W / 2 - 4;
  const alt = Math.max(0, G.phase === 'plane' ? P.pos.y : J.pos.y);
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,14,20,0.82)'; g.beginPath(); g.arc(cx, cy, R0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d7dde5'; g.lineWidth = 3; g.stroke();
  const MAXA = 2400;
  const ang = (a) => -Math.PI / 2 + (a / MAXA) * Math.PI * 2 * 0.92;
  const arc = (a0, a1, c) => { g.strokeStyle = c; g.lineWidth = R0 * 0.12; g.beginPath(); g.arc(cx, cy, R0 * 0.82, ang(a0), ang(a1)); g.stroke(); };
  arc(0, PULL_LO, '#ff4d3d'); arc(PULL_LO, PULL_HI, '#2bd36b'); arc(PULL_BEST_LO, PULL_BEST_HI, '#9dffb9'); arc(PULL_HI, 900, '#ffd21f');
  g.fillStyle = '#e8edf3'; g.font = `bold ${R0 * 0.13}px Rubik, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let a = 0; a <= 2200; a += 400) { const an = ang(a); g.fillText(String(a / 100), cx + Math.cos(an) * R0 * 0.62, cy + Math.sin(an) * R0 * 0.62); }
  const an = ang(Math.min(MAXA, alt));
  g.strokeStyle = alt < PULL_LO ? '#ff4d3d' : '#ffffff'; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(an) * R0 * 0.78, cy + Math.sin(an) * R0 * 0.78); g.stroke();
  g.fillStyle = '#1b222c'; g.beginPath(); g.arc(cx, cy, R0 * 0.3, 0, Math.PI * 2); g.fill();
  g.fillStyle = alt < PULL_LO && G.phase === 'free' ? '#ff6b5e' : alt < PULL_HI && G.phase === 'free' ? '#7dffad' : '#ffffff';
  g.font = `bold ${R0 * 0.26}px "Share Tech Mono", monospace`; g.fillText(String(Math.round(alt)), cx, cy - R0 * 0.03);
  g.fillStyle = '#9aa6b4'; g.font = `${R0 * 0.11}px Rubik, sans-serif`;
  const vs = G.phase === 'plane' ? 0 : Math.max(0, -J.vel.y) * 3.6;
  g.fillText(`m · ${Math.round(vs)} km/h`, cx, cy + R0 * 0.18);
}
function drawRadar() {
  const [W, H, g] = fit(radar);
  if (!W) return;
  const cx = W / 2, cy = H / 2, R0 = W / 2 - 3;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,20,34,0.7)'; g.beginPath(); g.arc(cx, cy, R0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.5; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.arc(cx, cy, R0 * 0.5, 0, Math.PI * 2); g.stroke();
  const me = G.phase === 'plane' ? P.pos : J.pos, hd = G.phase === 'plane' ? P.yaw : J.heading;
  const range = G.phase === 'free' ? 350 : 700;
  const toScr = (x, z) => {
    const dx = x - me.x, dz = z - me.z;
    // heading-up: forward (sin h, cos h) points up the screen
    const fw = dx * Math.sin(hd) + dz * Math.cos(hd), rt = -(dx * Math.cos(hd) - dz * Math.sin(hd));
    let sx = rt / range * R0, sy = -fw / range * R0;
    const l = Math.hypot(sx, sy); if (l > R0 - 6) { sx *= (R0 - 6) / l; sy *= (R0 - 6) / l; }
    return [cx + sx, cy + sy];
  };
  // target
  const [tx, ty] = toScr(0, 0);
  for (const [r, c] of [[7, '#ffffff'], [5, '#ff4d3d'], [2.2, '#ffffff']]) { g.fillStyle = c; g.beginPath(); g.arc(tx, ty, r, 0, Math.PI * 2); g.fill(); }
  // upcoming rings
  if (G.phase === 'free' || G.phase === 'plane') {
    for (let i = rings.length - 1; i >= G.nextRing; i--) {
      if (i > G.nextRing + 3) continue;
      const [x, y] = toScr(rings[i].pos.x, rings[i].pos.z);
      g.strokeStyle = i === G.nextRing ? '#ffd21f' : 'rgba(255,255,255,0.5)'; g.lineWidth = i === G.nextRing ? 3 : 1.5;
      g.beginPath(); g.arc(x, y, Math.max(3, rings[i].r / range * R0), 0, Math.PI * 2); g.stroke();
    }
  }
  // me
  g.fillStyle = '#4fb3ff'; g.beginPath(); g.moveTo(cx, cy - 8); g.lineTo(cx + 6, cy + 6); g.lineTo(cx, cy + 3); g.lineTo(cx - 6, cy + 6); g.closePath(); g.fill();
  // wind arrow (where the wind blows to)
  const wa = Math.atan2(G.wind.x, G.wind.y) - hd;
  const ws = G.wind.length();
  g.save(); g.translate(W - 16, 16); g.rotate(Math.PI - wa);
  g.strokeStyle = '#9fe0ff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, -9); g.lineTo(0, 9); g.moveTo(-5, 4); g.lineTo(0, 9); g.lineTo(5, 4); g.stroke();
  g.restore();
  g.fillStyle = '#ffffff'; g.font = 'bold 11px Rubik, sans-serif'; g.textAlign = 'center';
  g.fillText(`🎯 ${Math.round(Math.hypot(me.x, me.z))} m`, cx, H - 12);
  g.fillStyle = '#9fe0ff'; g.font = '9px Rubik, sans-serif'; g.fillText(`${ws.toFixed(1)} m/s`, W - 16, 34);
}
const hc = {};
const setT = (id, v) => { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } };
function updateHud() {
  setT('score', Math.max(0, G.score).toLocaleString('en-IN'));
  setT('rings', `${G.ringsHit}/${RING_N}`);
  const mult = Math.min(5, 1 + Math.floor((G.streak - 1) / 2));
  $('streak').classList.toggle('hidden', !(G.streak >= 3));
  setT('streakN', String(mult));
  const phaseTxt = { plane: 'IN THE PLANE', free: 'FREE FALL', opening: 'DEPLOYING…', canopy: J.reserve ? 'UNDER RESERVE' : 'UNDER CANOPY', landed: 'ON THE GROUND' }[G.phase] || '';
  setT('phase', phaseTxt);
  const help = {
    plane: 'Space — jump when the light is green',
    free: 'A/D turn · W dive faster · S slow down · Space pull',
    opening: '',
    canopy: 'A/D steer · W dive · hold S / Space to flare · C look up',
    landed: '',
  }[G.phase] || '';
  setT('helpLine', help);
  drawAlti(); drawRadar();
  // arrow to the next ring when it's off screen
  const r = rings[G.nextRing];
  const arrow = $('ringArrow');
  if (G.phase === 'free' && r) {
    const v = tmp.copy(r.pos).project(camera);
    const behind = v.z > 1;
    if (behind || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.88) {
      let x = v.x, y = v.y; if (behind) { x = -x; y = -y; }
      const a = Math.atan2(-y, x);
      const k = 0.85 / Math.max(Math.abs(x), Math.abs(y), 0.001);
      const W = innerWidth, H = innerHeight;
      arrow.style.transform = `translate(${(x * k * 0.5 + 0.5) * W - 17}px, ${(-y * k * 0.5 + 0.5) * H - 17}px) rotate(${a}rad)`;
      arrow.classList.remove('hidden');
    } else arrow.classList.add('hidden');
  } else arrow.classList.add('hidden');
}

// ======================= Loop =======================
let last = performance.now(), hudT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (G.state === 'play') {
    for (let k = 0, n = window.__fast || 1; k < n && G.state === 'play'; k++) update(dt);
    hudT -= dt; if (hudT <= 0) { hudT = 1 / 20; updateHud(); }
  }
  if (G.state === 'menu') { const a = t * 0.05; plane.position.set(Math.cos(a) * 1100, 520, Math.sin(a) * 1100); plane.rotation.set(0, -a, 0.25, 'YXZ'); for (const p of plane.userData.props) p.rotation.z += dt * 60; }
  updateCamera(dt, t);
  updateAir();
  // windsock points downwind
  const ws = windsock.userData.sock; ws.rotation.y = Math.atan2(G.wind.x, G.wind.y); ws.rotation.x = -0.6 + Math.min(0.6, G.wind.length() * 0.09) + Math.sin(t * 3) * 0.03;
  if (G.cheer > 0) { G.cheer -= dt; updateCrowd(t, true); if (G.cheer <= 0) updateCrowd(t, false); }
  if (!window.__norender) renderer.render(scene, camera);
}

// ======================= Menu, name, leaderboard =======================
function refreshMenu() {
  $('driverName').textContent = save.name || 'Skydiver';
  $('modes').innerHTML = MODES.map((m) => `<button class="mode ${m.id === save.mode ? 'sel' : ''}" data-id="${m.id}"><b>${m.name}</b><small>${m.desc}</small><span class="meta">Rings ${m.ringR * 2} m wide · wind ${m.wind} m/s · ×${m.mult} pts</span></button>`).join('');
  for (const b of $('modes').querySelectorAll('.mode')) b.addEventListener('click', () => { audio.init(); audio.click(); save.mode = b.dataset.id; persist(); refreshMenu(); });
  $('btnSfx').textContent = save.sfx ? '🔊' : '🔇';
}
let nameReturn = 'menu', helpThen = null;
function openName(ret) { nameReturn = ret; show('menu', 'nameScreen'); $('nameInput').value = save.name || ''; $('nameError').textContent = ''; setTimeout(() => $('nameInput').focus(), 50); }
function play() {
  if (!save.name) return openName('play');
  if (!save.helped) { save.helped = true; persist(); helpThen = startJump; show('menu', 'help'); return; }
  startJump();
}
$('nameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const n = cleanName($('nameInput').value);
  if (n.length < 2) { $('nameError').textContent = 'Please enter at least 2 letters'; return; }
  const renamed = save.name && save.name !== n;
  save.name = n; persist();
  if (renamed) leaderboard.rename(n);
  refreshMenu();
  if (nameReturn === 'play') play(); else show('menu');
});
let boardReturn = 'menu', boardTab = 'global';
function openBoard(ret) { boardReturn = ret; show(ret, 'board'); renderBoard(); }
async function renderBoard() {
  $('tabGlobal').classList.toggle('active', boardTab === 'global');
  $('tabMine').classList.toggle('active', boardTab === 'mine');
  const list = $('boardList');
  list.innerHTML = '<div class="board-empty">Loading…</div>';
  const row = (e, rank) => `<div class="board-row ${e.me ? 'me' : ''}"><span>${rank}</span><span>${esc(e.name || 'Skydiver')}</span><span class="sc">${Number(e.score || 0).toLocaleString('en-IN')}</span><span>${e.rides || 0}</span><span class="duty-c hide-sm">${esc(e.duty || '')}</span></div>`;
  if (boardTab === 'mine') {
    const runs = leaderboard.localRuns();
    $('boardMode').textContent = 'Your best jumps on this device';
    list.innerHTML = runs.length ? runs.slice(0, 20).map((e, i) => row(e, i + 1)).join('') : '<div class="board-empty">No jumps yet — go jump!</div>';
    return;
  }
  try {
    const { entries, you, offline } = await leaderboard.fetchGlobal();
    $('boardMode').textContent = leaderboard.label;
    if (offline) { const runs = leaderboard.localRuns(); list.innerHTML = runs.length ? runs.slice(0, 20).map((e, i) => row({ ...e, me: true }, i + 1)).join('') : '<div class="board-empty">No jumps yet — be the first!</div>'; return; }
    list.innerHTML = entries.length ? entries.map((e, i) => row(e, i + 1)).join('') + (you ? row(you, you.rank) : '') : '<div class="board-empty">No scores yet — be the first!</div>';
  } catch (e) {
    list.innerHTML = '<div class="board-empty">Couldn\'t load the leaderboard. Showing this device.</div>' + leaderboard.localRuns().slice(0, 20).map((e2, i) => row(e2, i + 1)).join('');
  }
}
function goMenu() { G.state = 'menu'; G.phase = 'menu'; clearRings(); mainCanopy.visible = reserveCanopy.visible = body.visible = false; hands.visible = false; audio.update(0, 'off'); show('menu'); refreshMenu(); }

// ======================= Input =======================
function actionDown() {
  audio.init();
  if (G.state !== 'play') return;
  if (G.phase === 'plane') jump();
  else if (G.phase === 'free') pull(false);
  else input.action = true;
}
function actionUp() { input.action = false; }
function togglePause() {
  if (G.state === 'play') { G.state = 'paused'; show('hud', 'pause'); audio.update(0, 'off'); }
  else if (G.state === 'paused' && !$('pause').classList.contains('hidden')) { G.state = 'play'; show('hud'); last = performance.now(); }
}
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  input.keys.add(e.code);
  if (e.code === 'Space') actionDown();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyC') G.lookUp = true;
});
addEventListener('keyup', (e) => { input.keys.delete(e.code); if (e.code === 'Space') actionUp(); if (e.code === 'KeyC') G.lookUp = false; });
addEventListener('blur', () => { input.keys.clear(); input.action = false; });
{
  const b = $('btnAction');
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); actionDown(); });
  b.addEventListener('pointerup', actionUp); b.addEventListener('pointercancel', actionUp);
  // joystick
  const joy = $('joy'), knob = $('joyKnob');
  let jid = null;
  const move = (e) => {
    const r = joy.getBoundingClientRect(), R0 = r.width / 2;
    let x = (e.clientX - r.left - R0) / R0, y = (e.clientY - r.top - R0) / R0;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    input.joyX = Math.abs(x) < 0.12 ? 0 : x; input.joyY = Math.abs(y) < 0.12 ? 0 : -y;
    knob.style.transform = `translate(${x * R0 * 0.6}px, ${y * R0 * 0.6}px)`;
  };
  joy.addEventListener('pointerdown', (e) => { audio.init(); jid = e.pointerId; joy.setPointerCapture(jid); move(e); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) move(e); });
  const end = () => { jid = null; input.joyX = input.joyY = 0; knob.style.transform = ''; };
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
  // look around by dragging the view
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (G.state !== 'play') return; drag = { x: e.clientX, y: e.clientY }; G.look.drag = true; });
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    G.look.yaw = Math.max(-2.6, Math.min(2.6, G.look.yaw + (e.clientX - drag.x) * 0.005));
    G.look.pitch = Math.max(-0.9, Math.min(1.4, G.look.pitch + (e.clientY - drag.y) * 0.005));
    drag = { x: e.clientX, y: e.clientY };
  });
  addEventListener('pointerup', () => { drag = null; G.look.drag = false; });
}
const click = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); audio.init(); fn(); });
click('btnPlay', () => { audio.click(); play(); });
click('btnAgain', () => startJump());
click('btnMenu', () => goMenu());
click('btnBoard', () => openBoard('menu'));
click('btnOverBoard', () => openBoard('over'));
click('boardBack', () => show(boardReturn));
click('tabGlobal', () => { boardTab = 'global'; renderBoard(); });
click('tabMine', () => { boardTab = 'mine'; renderBoard(); });
click('btnDriver', () => openName('menu'));
click('btnHelp', () => { helpThen = null; show('menu', 'help'); });
click('btnHelp2', () => { helpThen = null; show('hud', 'pause', 'help'); });
click('helpOk', () => { if (helpThen) { const f = helpThen; helpThen = null; f(); } else if (G.state === 'paused') show('hud', 'pause'); else show('menu'); });
click('btnPause', () => togglePause());
click('btnResume', () => togglePause());
click('btnQuit', () => goMenu());
click('btnSfx', () => { save.sfx = !save.sfx; audio.setSfx(save.sfx); persist(); refreshMenu(); });

// ======================= Boot =======================
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 88 : 75; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize();
G.windBase = new THREE.Vector2(2, 1); G.wind.copy(G.windBase);
plane.position.set(0, 320, -600);
makeClouds(new THREE.Vector3());
$('loading').classList.add('hidden');
show('menu'); refreshMenu();
requestAnimationFrame(frame);
window.__game = { G, J, P, rings, renderer, scene, camera, startJump, jump, pull, input };
