/* ==========================================================================
   3B SOYAĞACI (tree3d.js)
   Aile verisini gerçekçi bir ağaca dönüştürür: gövde kök çift, kalın dallar
   çocukları, ince dallar torunlar. Veri 2B ekranla aynı veritabanından okunur.
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ---------- Aile verisi: sitenin kendi veritabanından ---------- */
const $ = id => document.getElementById(id);
const fail = (msg, link = true) => {
  const f = $('fail'); f.hidden = false; f.style.opacity = 1; f.textContent = msg; window.ready = 1;
  if (link) { const a = document.createElement('a'); a.href = 'index.html'; a.textContent = '2B görünüme dön'; f.append(document.createElement('br'), a); }
  throw new Error(msg);
};
const DB = await new Promise(done => {
  let first = true;
  Database.init().then(() => Database.onDataChange((people, rels) => {
    if (first && Database.isLiveFirebase && !Object.keys(people || {}).length) { first = false; return; }          // canlı veri henüz gelmedi
    done({ people: people || {}, rels: rels || {} });
  })).catch(() => done({ people: {}, rels: {} }));
});
const NOW = new Date().getFullYear(), QS = new URLSearchParams(location.search);
const yearOf = d => { const m = /\d{4}/.exec(d || ''); return m ? +m[0] : 0; };
const { up: UPS, down: DOWNS, sp: MATES } = Kinship.buildGraph(DB.people, DB.rels);
const uniq = l => [...new Set(l)];
const kidsOf = id => uniq(DOWNS[id]).sort((a, b) => (DB.people[a].birthDate || '9999').localeCompare(DB.people[b].birthDate || '9999'));
const treeOf = id => {                                                                          // kökten gelen kan bağı + eşler
  const blood = new Set([id]), all = new Set(), q = [id];
  while (q.length) { const c = q.shift(); all.add(c); MATES[c].forEach(s => all.add(s)); for (const k of kidsOf(c)) if (!blood.has(k)) { blood.add(k); q.push(k); } }
  return all;
};
const ROOTS = [];                                                                               // olası kökler, kalabalıktan aza
{
  const skip = new Set();
  for (const id of Object.keys(DB.people)) { if (UPS[id].length || !DOWNS[id].length || skip.has(id) || MATES[id].some(s => UPS[s].length)) continue;        // eşinin ailesi kayıtlıysa o ağacın içindedir
    MATES[id].forEach(s => { if (!UPS[s].length) skip.add(s); }); ROOTS.push({ id, all: treeOf(id) }); }
  if (!ROOTS.length) for (const id of Object.keys(DB.people)) if (!UPS[id].length && DOWNS[id].length) ROOTS.push({ id, all: treeOf(id) });      // döngüsel kayıt
  ROOTS.sort((a, b) => b.all.size - a.all.size);
}
if (!Object.keys(DB.people).length) fail('Aile kaydı okunamadı ya da henüz kişi eklenmemiş.');
if (!ROOTS.length) fail('3B ağaç için en az bir anne ya da baba ile çocuk ilişkisi gerekiyor.');
const want = QS.get('kisi'), ROOT = ROOTS.find(r => r.id === QS.get('kok')) || (want && ROOTS.find(r => r.all.has(want))) || ROOTS[0];

const P = [], IDX = {};
{
  const add = (id, up, depth, mateOf) => {
    const d = DB.people[id], p = { i: P.length, id, d, name: (d.firstName || '?').trim() || '?', full: `${d.firstName || ''} ${d.lastName || ''}`.trim() || '?', sex: d.gender === 'female' ? 'f' : 'm', up, depth, kids: [], mates: [], born: yearOf(d.birthDate), dead: yearOf(d.deathDate), gone: !!d.deathDate };
    if (mateOf !== undefined) p.mateOf = mateOf; P.push(p); IDX[id] = p.i; return p;
  };
  // Tek çocukla süren üst kuşaklar gövdenin dibinde durur; dallanma, birden çok çocuğun olduğu kişide başlar
  const chain = [ROOT.id]; for (;;) { const k = kidsOf(chain[chain.length - 1]); if (k.length !== 1 || !DOWNS[k[0]].length || chain.includes(k[0])) break; chain.push(k[0]); }
  const trunkId = chain.pop(); add(trunkId, -1, 0); let below = 0;
  chain.reverse().forEach((id, k) => { const a = add(id, -1, -1 - k); P[below].up = a.i; below = a.i; });
  const q = [0];
  while (q.length) { const c = P[q.shift()]; for (const k of kidsOf(c.id)) if (IDX[k] === undefined) { const n = add(k, c.i, c.depth + 1); c.kids.push(n.i); q.push(n.i); } }
  const blood = P.length;
  for (let i = 0; i < blood; i++) for (const s of uniq(MATES[P[i].id])) { if (IDX[s] === undefined) add(s, -1, P[i].depth, i); P[i].mates.push(IDX[s]); }
  // Tarihi girilmemiş kişilere yalnızca canlandırma için yaklaşık yıl
  P.forEach(p => { p.est = p.born; });
  for (let r = 0; r < 12; r++) for (const p of P) if (!p.est) {
    const m = p.mateOf !== undefined ? P[p.mateOf] : null, sib = p.up >= 0 ? P[p.up].kids.map(k => P[k].est).filter(Boolean) : [], ks = p.kids.map(k => P[k].est).filter(Boolean);
    const m2 = p.mates.map(k => P[k].est).filter(Boolean);
    if (m && m.est) p.est = m.est; else if (sib.length) p.est = Math.max(...sib); else if (ks.length) p.est = Math.min(...ks) - 27; else if (m2.length) p.est = m2[0]; else if (p.up >= 0 && P[p.up].est) p.est = P[p.up].est + 27;
  }
  const top = P[0].est || NOW - 80; P.forEach(p => { p.est = Math.min(NOW, p.est || top + 27 * p.depth); });
  P.forEach(p => { if (p.gone && !p.dead) p.dead = Math.min(NOW, p.est + 75); });
}
const START = Math.min(NOW - 5, Math.min(...P[0].kids.map(k => P[k].est)) - 1);
P.forEach(p => {
  if (p.depth <= 0) { p.join = Math.min(p.est, START - 24); return; }
  if (p.mateOf === undefined) { p.join = Math.max(START + 1, p.est); return; }
  const m = P[p.mateOf], ks = m.kids.filter(k => UPS[P[k].id].includes(p.id)).map(k => P[k].est);
  p.join = Math.min(NOW, Math.max(START, ks.length ? Math.min(...ks) - 2 : Math.max(m.est, p.est) + 25));
});
P.forEach(p => { if (p.dead && p.dead < p.join) p.join = Math.max(START - 24, p.dead - 1); });
const GUESS = P.some(p => !p.born);
const base = i => P[i].mateOf !== undefined ? P[i].mateOf : i;                                    // eşin dalı
const line = i => { const r = []; if (P[i].mateOf !== undefined) { r.push(i); i = P[i].mateOf; } r.push(i); while (P[i].up >= 0) r.push(i = P[i].up); return r; };
const under = i => [i, ...P[i].kids.flatMap(under)];
const limbOf = i => line(i).find(x => P[x].depth === 1 && P[x].mateOf === undefined);
const life = p => p.d.birthDate || p.gone ? Utils.getLifeSpan(p.d.birthDate, p.d.deathDate).replace(/ — ?/, '–').replace(/–$/, '') : 'tarih girilmemiş';
const pair = p => [p, ...p.mates.map(k => P[k])].map(x => x.name).join(' & ');
let meId = Kinship.getMeId(DB.people), KIN = {};
const kinUp = () => { KIN = meId ? Kinship.computeAll(meId, DB.people, DB.rels) : {}; };
kinUp();
const wayOf = (a, b) => { const A = line(a), B = line(b), c = A.find(x => B.includes(x)); return c === undefined ? [] : [...A.slice(0, A.indexOf(c) + 1), ...B.slice(0, B.indexOf(c)).reverse()]; };

/* ---------- Sahne ---------- */
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 700;
let gl;
try { gl = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' }); }
catch (e) { fail('Bu tarayıcı 3B görünümü açamıyor.'); }
gl.setPixelRatio(Math.min(devicePixelRatio, small ? 1.6 : 1.75));
gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false;
gl.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, 1, .1, 260);
const DAYFOG = new THREE.Color('#e0b981'), NIGHTFOG = new THREE.Color('#0d1322');
scene.fog = new THREE.Fog(DAYFOG.clone(), 32, 150);
const ctl = new OrbitControls(cam, gl.domElement);
Object.assign(ctl, { enableDamping: true, dampingFactor: .07, enablePan: false, minPolarAngle: .8, maxPolarAngle: 1.68, minDistance: 3, maxDistance: 30, rotateSpeed: .55 });

let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + (b - a) * rnd();
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), lerp = THREE.MathUtils.lerp;
const SUN = V(small ? -.13 : -.3, .33, -.92).normalize();

const sun = new THREE.DirectionalLight('#ffd29a', 5); sun.position.copy(SUN).multiplyScalar(24).add(V(0, 2, 0)); sun.target.position.set(0, 2, 0); sun.castShadow = true;
sun.shadow.mapSize.setScalar(small ? 1536 : 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -7, near: 1, far: 52 });
sun.shadow.bias = -.0007; sun.shadow.normalBias = .04; sun.shadow.radius = 4;
const fill = new THREE.HemisphereLight('#f3e6cf', '#8a8245', .9), lamp = new THREE.PointLight('#ff9a3c', 0, 15, 1.4); lamp.position.set(.4, 2.9, 1.2);
scene.add(sun, sun.target, fill, lamp);
{ // gerçek sabah ışığı ölçümü
  const b = Uint8Array.from(atob(TREE3D_TEXTURES.isik), c => c.charCodeAt(0)), d = new EXRLoader().parse(b.buffer);
  const t = new THREE.DataTexture(d.data, d.width, d.height, d.format, d.type); t.colorSpace = THREE.LinearSRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  const p = new THREE.PMREMGenerator(gl); scene.environment = p.fromEquirectangular(t).texture; scene.environmentRotation.y = 2.6; t.dispose();
}
const load = (u, srgb, rep) => { const t = new THREE.TextureLoader().load(u, () => { gl.shadowMap.needsUpdate = true; }); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = small ? 4 : 8; return t; };

const U = { uYear: { value: NOW }, uTime: { value: 0 }, uNight: { value: 0 }, uSun: { value: V() }, uState: { value: null } };
{ // gökyüzü
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uNight: U.uNight, uTime: U.uTime, uS: { value: SUN } },
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vD;uniform float uNight,uTime;uniform vec3 uS;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
      void main(){vec3 d=normalize(vD);float y=max(d.y,0.),s=max(dot(d,uS),0.);
        vec3 day=mix(vec3(1.12,.62,.27),vec3(.42,.62,.78),smoothstep(0.,.34,y));day=mix(day,vec3(.07,.25,.56),smoothstep(.16,.8,y));
        vec2 q=d.xz/(y+.16);float c=smoothstep(.42,.74,fbm(q*vec2(.7,1.1)+uTime*.004))*smoothstep(.02,.2,y);
        day=mix(day,mix(vec3(1.1,.74,.54),vec3(1.9,1.1,.5),pow(s,3.)),c*.85);
        day+=vec3(1.5,.82,.3)*pow(s,8.)*.3+vec3(1.5,.9,.36)*pow(s,90.)+vec3(24.,17.,9.)*smoothstep(.99965,.99985,s);
        vec3 ng=mix(vec3(.075,.10,.17),vec3(.010,.018,.05),smoothstep(0.,.6,y));
        vec2 g=vec2(atan(d.z,d.x)*150.,d.y*170.);float st=step(.991,h(floor(g)))*smoothstep(.42,.0,length(fract(g)-.5))*smoothstep(.06,.35,y);
        ng+=vec3(.75,.8,1.)*st*1.5*(1.-c)+vec3(.05,.065,.1)*c;ng+=vec3(.16,.2,.3)*pow(s,14.)+vec3(3.2,3.2,3.)*smoothstep(.9988,.9992,s);
        gl_FragColor=vec4(mix(day,ng,uNight),1.);}`
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 24), m); s.renderOrder = -2; scene.add(s);
}
const tint = [];                                                                               // gece kararan düz renkli parçalar
{ // ufuk: sisin içinde ağaçlı sırtlar
  const w = 4096, h = 512, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d');
  const L = [[150, 44, '#c9b9a0', 0], [215, 34, '#a9a680', 30], [285, 24, '#838a52', 62], [352, 16, '#59662f', 104]];
  L.forEach(([y0, amp, col, tree], k) => {
    const f = X => { const a = X / w * Math.PI * 2; return y0 - amp * (Math.sin(a * (3 + k) + k * 2) + .6 * Math.sin(a * (7 + k * 2) + k) + .25 * Math.sin(a * 23 + k * 5)); };
    const g = x.createLinearGradient(0, y0 - 60, 0, y0 + 90); g.addColorStop(0, col); g.addColorStop(1, ['#dcc6a0', '#cdbb88', '#b3a967', '#8f8f4c'][k]); x.fillStyle = g;
    x.beginPath(); x.moveTo(0, h); for (let X = 0; X <= w; X += 8) x.lineTo(X, f(X)); x.lineTo(w, h); x.fill(); x.fillStyle = col;
    if (tree) for (let i = 0; i < 300; i++) {
      const X = rr(0, w); if (Math.sin(X * .006 + k * 2) + Math.sin(X * .0021 + k) < -.15 + rr(-.3, .3)) continue; const s = tree * rr(.35, .8), Y = f(X) + 3;
      for (let j = 0; j < 15; j++) { const a = rr(0, 7), r = rr(0, .48) * s; for (const o of [-w, 0, w]) { x.beginPath(); x.arc(X + o + Math.cos(a) * r * .9, Y - s * .6 + Math.sin(a) * r * .8, s * rr(.12, .25), 0, 7); x.fill(); } }
      x.fillRect(X - s * .035, Y - s * .3, s * .07, s * .35);
    }
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(96, 96, 22, 72, 1, true), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.position.y = 3.2; m.renderOrder = -1; scene.add(m); tint.push([m.material, new THREE.Color(1, 1, 1), new THREE.Color(.075, .11, .21)]);
}
const hill = (x, z) => { const r = Math.hypot(x, z); return .2 * Math.sin(x * .17 + 1) * Math.cos(z * .2) * Math.min(1, r / 9) + .3 * Math.exp(-r * r / 7) + Math.max(0, r - 26) * .05 * (.6 + .6 * Math.sin(Math.atan2(z, x) * 4)); };
const GLSL_N = 'float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}\n';
{ // çayır zemini
  const g = new THREE.RingGeometry(.01, 94, 96, 60); g.rotateX(-Math.PI / 2); const p = g.attributes.position, uv = [];
  for (let i = 0; i < p.count; i++) { p.setY(i, hill(p.getX(i), p.getZ(i))); uv.push(p.getX(i) * .32, p.getZ(i) * .32); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ map: load(TREE3D_TEXTURES.cim, 1, 1), roughness: 1, envMapIntensity: .5 });
  m.onBeforeCompile = s => {
    s.vertexShader = 'varying vec2 vG;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position.xz;');
    s.fragmentShader = 'varying vec2 vG;\n' + GLSL_N + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nfloat q=n2(vG*.35)*.6+n2(vG*1.7)*.4;diffuseColor.rgb*=mix(vec3(.85,1.6,.55),vec3(1.5,1.9,.7),q);diffuseColor.rgb*=mix(.45,1.,smoothstep(.3,2.2,length(vG)));');
  };
  const o = new THREE.Mesh(g, m); o.receiveShadow = true; scene.add(o);
}

/* ---------- Kişi durumu: gölgelendiriciye doku ile gider ---------- */
const N = P.length, S = new Float32Array(N * 4), goal = new Float32Array(N * 2);               // soluk, vurgu, katılış, vefat
P.forEach((p, i) => { S[i * 4 + 2] = p.join; S[i * 4 + 3] = p.dead || 9999; });
const tex = new THREE.DataTexture(S, N, 1, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true; U.uState.value = tex;
const HEAD = 'attribute float aP;uniform float uYear,uTime,uNight;uniform highp sampler2D uState;varying vec4 vS;\n';
const patch = (mat, attrs, uv, body, frag) => {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = HEAD + attrs + '\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvS=texelFetch(uState,ivec2(int(aP+.5),0),0);' + uv).replace('#include <begin_vertex>', 'vec3 transformed=position;' + body);
    if (frag) frag(s);
  };
  return mat;
};
const FH = 'varying vec4 vS;uniform float uYear,uTime,uNight;uniform vec3 uSun;\n';

/* ---------- Dallar ---------- */
const bark = { pos: [], axis: [], t: [], p: [], uv: [], idx: [] };
function tube(curve, r0, r1, person, seg, sides, collar = 0) {
  const base = bark.t.length, fr = curve.computeFrenetFrames(seg, false), len = curve.getLength(), ph = rr(0, 9), wrap = Math.max(1, Math.round(r0 * 5.2)), root = person === 0;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = curve.getPointAt(t);
    let r = r0 + (r1 - r0) * Math.pow(t, .8) + r0 * collar * Math.exp(-t * len * 5);
    if (root) r += .5 * Math.exp(-t * 13);
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2;
      const w = root ? 1 + .3 * Math.exp(-t * 7) * Math.pow(Math.abs(Math.sin(a * 2.5 + 1 + t * 2)), 1.5) - .1 * Math.exp(-t * 7) + .05 * Math.sin(a * 3 + t * 10) + .035 * Math.sin(a * 7 - t * 16) : 1 + .07 * Math.sin(a * 2 + t * 7 + ph) + .045 * Math.sin(a * 3 - t * 12 + ph);
      const n = fr.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      bark.pos.push(c.x + n.x * r * w, c.y + n.y * r * w * (root && t < .04 ? .6 : 1), c.z + n.z * r * w); bark.axis.push(c.x, c.y, c.z);
      bark.t.push(t); bark.p.push(person); bark.uv.push(j / sides * wrap, t * len * .55 + ph);
      if (i < seg && j < sides) { const k = base + i * (sides + 1) + j, q = sides + 1; bark.idx.push(k, k + 1, k + q, k + 1, k + q + 1, k + q); }
    }
  }
}
const bend = (a, dir, len, lift, wild) => {
  const pts = [a.clone()], d = dir.clone().normalize(), p = a.clone(), n = 6;
  for (let i = 1; i <= n; i++) { d.addScaledVector(UP, lift / n).add(V(rr(-1, 1), rr(-.8, .8), rr(-1, 1)).multiplyScalar(wild)).normalize(); p.addScaledVector(d, len / n); pts.push(p.clone()); }
  return new THREE.CatmullRomCurve3(pts);
};
const cards = [], spot = [], hang = [], Q = small ? 1.5 : 2.1;
function leafy(curve, who, n, t0, t1, size) {                                                    // yapraklı ince dallar gerçek dala bağlı durur
  for (let i = 0; i < n * Q * F; i++) {
    const t = lerp(t0, t1, Math.pow(rnd(), .75)), at = curve.getPointAt(Math.min(1, t)), tg = curve.getTangentAt(Math.min(1, t));
    const out = V(rr(-1, 1), rr(-.75, 1), rr(-1, 1)).normalize();
    cards.push({ at, dir: tg.multiplyScalar(.55).add(out).addScaledVector(UP, .12).normalize(), who: who[i % who.length], s: size * rr(.5, .86) });
  }
}
const heads = P[0].kids, n1 = heads.length, F = THREE.MathUtils.clamp(130 / P.length, .42, 2.4);          // kalabalıkta kişi başı yaprak azalır
const own = i => [i, ...P[i].mates.filter(m => P[m].mateOf === i)];
const trunk = new THREE.CatmullRomCurve3([V(0, -.1, 0), V(.07, .8, .03), V(-.1, 1.7, .06), V(.07, 2.6, -.07), V(-.04, 3.5, 0), V(.1, 4.5, .07), V(.02, 5.5, 0)]);
tube(trunk, .43, .08, 0, 64, 40); spot[0] = V(0, 1.1, 0); leafy(trunk, own(0), 46 / F, .72, 1, .95);
P.filter(p => p.depth < 0 && p.mateOf === undefined).forEach((p, k) => { spot[p.i] = V(0, Math.max(.1, .55 - k * .3), .3); });
{ let k = 0; for (const p of P) if (p.depth <= 0) { const a = 1.05 + k++ * 1.1; hang[p.i] = V(Math.cos(a) * 1.05, 2.2 + (k % 3) * .22, Math.sin(a) * 1.05); } }
const hangMates = (i, at) => own(i).slice(1).forEach((m, k) => { hang[m] = at.clone().add(V(rr(-.12, .12) - k * .2, -.45 - k * .14, .1 + k * .1)); });

function twig(g, from, m, cnt, len) {                                                              // torunlar ve sonrası
  const u = cnt > 1 ? m / (cnt - 1) : .5, t = cnt > 2 ? .45 + .5 * u : .7 + m * .1, tg = from.getTangentAt(.8), s2 = V().crossVectors(tg, UP).normalize();
  const w = cnt > 1 ? (m % 2 ? 1 : -1) * (cnt > 2 ? 1.15 - .5 * u : 1) : .5;
  const tw = bend(from.getPointAt(t), tg.clone().addScaledVector(s2, w * .95).addScaledVector(UP, cnt > 2 ? .45 * Math.cos(m * 2.1) : .3 - m * .25), len, .15, .24);
  tube(tw, .026 * len + .004, .009, g, 12, 6, .3); spot[g] = tw.getPointAt(1); leafy(tw, own(g), 19, .25, 1, .7);
  hang[g] = tw.getPointAt(1).add(V(0, -.36, 0)); hangMates(g, tw.getPointAt(.7));
  P[g].kids.forEach((k, j) => twig(k, tw, j, P[g].kids.length, Math.max(.4, len * .72)));
}
const rank = heads.map((s, k) => [under(s).length, k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[1]);                // kalabalık aileler alta
heads.forEach((s, k) => {
  const o = rank.indexOf(k), h = n1 > 4 ? o / (n1 - 1) : n1 > 1 ? .1 + .55 * o / (n1 - 1) : .4, az = o * (n1 === 2 ? Math.PI * .94 : 2.39996) + 2.2, el = .3 + h * .85, kids = P[s].kids, wide = Math.min(6, kids.length);
  const tt = .4 + h * .5, from = trunk.getPointAt(tt), dir = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  const limb = bend(from, dir, 2.5 + wide * .17 - h * .5, .3, .17), tr = .43 - .35 * Math.pow(tt, .8);
  tube(limb, Math.min(.165, tr * .62), .045, s, 34, 16, .4); spot[s] = limb.getPointAt(.8);
  leafy(limb, own(s), 30, .5, 1, .92);
  hang[s] = limb.getPointAt(.62).add(V(0, -.5, 0)); hangMates(s, limb.getPointAt(.76).add(V(.12, -.1, .1)));
  const side = V().crossVectors(dir, UP).normalize(), over = V().crossVectors(side, dir).normalize();
  kids.forEach((c, j) => {
    const u = kids.length > 1 ? j / (kids.length - 1) : .5, t = .48 + .46 * (1 - Math.abs(u - .5) * 1.5), fan = (u - .5) * 2.4;
    const d2 = limb.getTangentAt(t).multiplyScalar(.9).addScaledVector(side, fan).addScaledVector(over, (kids.length > 5 ? .75 : .45) * (j % 2 ? 1 : -.12) + .2);
    const br = bend(limb.getPointAt(t), d2, 1.5, .25, .2); tube(br, .066, .022, c, 20, 9, .35); spot[c] = br.getPointAt(.82);
    leafy(br, own(c), 34, .3, 1, .82);
    hang[c] = br.getPointAt(.7).add(V(0, -.42, 0)); hangMates(c, br.getPointAt(1));
    P[c].kids.forEach((g, m) => twig(g, br, m, P[c].kids.length, .95));
  });
});
for (const p of P) if (p.mateOf !== undefined) { spot[p.i] = spot[p.mateOf]; hang[p.i] = hang[p.i] || hang[p.mateOf].clone().add(V(.2, -.1, 0)); }
{
  const g = new THREE.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  F('position', bark.pos, 3); F('aAxis', bark.axis, 3); F('aT', bark.t, 1); F('aP', bark.p, 1); F('uv', bark.uv, 2); g.setIndex(bark.idx); g.computeVertexNormals();
  const attrs = 'attribute vec3 aAxis;attribute float aT;varying float vT;varying float vHi;';
  const body = 'vT=aT;vHi=position.y;float g=clamp((uYear-vS.z+1.)/9.,0.,1.);float k=clamp((g*1.25-aT)*5.,0.,1.)*mix(.5,1.,clamp((uYear-vS.z)/45.,0.,1.));transformed=aAxis+(position-aAxis)*k*(1.+vS.y*mix(.9,.05,clamp(length(position-aAxis)*8.,0.,1.)));';
  const mat = patch(new THREE.MeshStandardMaterial({ map: load(TREE3D_TEXTURES.kabuk, 1, 1), normalMap: load(TREE3D_TEXTURES.kabukN, 0, 1), normalScale: new THREE.Vector2(1.5, 1.5), roughness: .95, envMapIntensity: .55 }), attrs, '', body, s => {
    s.fragmentShader = FH + 'varying float vT;varying float vHi;\n' + s.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=vec3(1.42,1.1,.82);diffuseColor.rgb*=mix(1.,.62,smoothstep(3.,5.,vHi))*mix(.5,1.,smoothstep(-.1,.7,vHi));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.33))),vS.x*.6);')
      .replace('#include <emissivemap_fragment>', 'float pulse=.55+.45*sin(vHi*3.2-uTime*3.4);float rim=.35+.65*pow(1.-abs(normalize(vNormal).z),1.4);totalEmissiveRadiance+=vec3(1.25,.36,.03)*vS.y*(.12+pulse*pulse*1.1)*(.35+rim);');
  });
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  m.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), attrs, '', body);
  // gövde derinlik malzemesinde uv yok; durum satırını doğrudan ekle
  const dm = m.customDepthMaterial, old = dm.onBeforeCompile; dm.onBeforeCompile = s => { old(s); if (!s.vertexShader.includes('vS=texelFetch')) s.vertexShader = s.vertexShader.replace('vec3 transformed=position;', 'vS=texelFetch(uState,ivec2(int(aP+.5),0),0);vec3 transformed=position;'); };
  scene.add(m);
}

/* ---------- Yapraklar: fotoğraf dokulu meşe dalları ---------- */
{
  const pos = [], uv = [], idx = [];
  for (let q = 0; q < 2; q++) {
    const b = pos.length / 3; for (let i = 0; i <= 3; i++) for (let j = 0; j <= 2; j++) { const y = i / 3, x = (j / 2 - .5) * .72, z = -.2 * y * y + (j === 1 ? .06 : 0); pos.push(...(q ? [z, y, x] : [x, y, z])); uv.push(j / 2, i / 3); }
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const k = b + i * 3 + j; idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const n = cards.length, ap = new Float32Array(n), an = new Float32Array(n * 4), as = new Float32Array(n * 2), mid = V(0, 4.1, 0);
  const attrs = 'attribute vec4 aN;attribute vec2 aSeed;varying vec2 vSeed;varying float vA;';
  const uvs = 'float gold=step(aSeed.x*3.5,uYear-vS.w);float at=uv.x*.49+.005+gold*.5;vAlphaMapUv.x=at;\n#ifdef USE_MAP\nvMapUv.x=at;\n#endif\n';
  const body = 'vSeed=aSeed;vA=aN.w;float g=clamp((uYear-vS.z-aSeed.x*3.5)/6.,0.,1.);g=g*(2.-g);float thin=max(vS.x*(1.-vS.y)*.93,vS.y*.72);transformed*=g*(1.-smoothstep(1.-thin-.04,1.-thin+.001,aSeed.x*.96));float w=uTime*1.15+aSeed.x*30.;transformed.x+=(sin(w)+.5*sin(w*2.7))*.035*position.y*position.y;transformed.z+=cos(w*.83)*.035*position.y*position.y;';
  const alpha = load(TREE3D_TEXTURES.yaprakAlfa, 0);
  const mat = patch(new THREE.MeshStandardMaterial({ map: load(TREE3D_TEXTURES.yaprak, 1), alphaMap: alpha, alphaTest: .4, side: THREE.DoubleSide, roughness: .85, envMapIntensity: .5 }), attrs, uvs, body, s => {
    s.vertexShader = s.vertexShader.replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal=normalize(normalMatrix*(mix(mat3(instanceMatrix)*normal,aN.xyz*length(instanceMatrix[1].xyz),.68)));');
    s.fragmentShader = FH + 'varying vec2 vSeed;varying float vA;\n' + s.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')
      .replace('#include <alphamap_fragment>', 'vec2 px=fwidth(vAlphaMapUv)*vec2(1024.,768.);float mip=max(0.,log2(max(px.x,px.y)));diffuseColor.a*=texture2D(alphaMap,vAlphaMapUv).g*(1.+mip*.28);')
      .replace('#include <color_fragment>', 'float old=step(vSeed.x*3.5,uYear-vS.w);vec3 tn=mix(mix(vec3(.50,.68,.36),vec3(.92,.86,.40),vSeed.x*vSeed.x),vec3(1.1,.82,.5),old);diffuseColor.rgb*=tn*mix(.3,1.12,vA*vA);float gy=dot(diffuseColor.rgb,vec3(.3,.5,.2));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(gy)*vec3(1.15,1.05,.82),vS.x*(1.-vS.y)*.7);')
      .replace('#include <emissivemap_fragment>', `vec3 ray=-normalize(vViewPosition);float thru=max(dot(ray,uSun),0.);
        totalEmissiveRadiance+=diffuseColor.rgb*mix(vec3(1.15,1.05,.3),vec3(1.5,.95,.3),old)*(.07+1.15*pow(thru,5.))*vA*vA*(1.-uNight);
        totalEmissiveRadiance+=diffuseColor.rgb*vec3(2.6,1.15,.34)*uNight*(.1+1.5*vSeed.y*vSeed.y)*clamp((uYear-vS.z)/6.,0.,1.);`);
  });
  const m = new THREE.InstancedMesh(g, mat, n), o = new THREE.Object3D(), t = V();
  cards.forEach((l, i) => {
    o.position.copy(l.at); o.quaternion.setFromUnitVectors(UP, l.dir); o.rotateY(rr(0, 6.28)); o.scale.setScalar(l.s); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    t.copy(l.at).addScaledVector(l.dir, l.s * .6); const near = Math.min(...[l.who].map(w => t.distanceTo(hang[w])));
    const v = t.clone().sub(mid), rad = Math.hypot(v.x / 3.5, v.y / 3, v.z / 3.5); v.y += .8; v.normalize();
    ap[i] = l.who; as[i * 2] = rnd(); as[i * 2 + 1] = near < .001 ? 1 : lerp(rnd(), Math.exp(-near * near * 2.2), .6); an.set([v.x, v.y, v.z, THREE.MathUtils.smoothstep(rad + v.y * .18, .25, 1.02)], i * 4);
  });
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(ap, 1)); g.setAttribute('aN', new THREE.InstancedBufferAttribute(an, 4)); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(as, 2));
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  m.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: alpha, alphaTest: .4, side: THREE.DoubleSide }), attrs, uvs, body); scene.add(m);
}

/* ---------- Fenerler: gece herkes için bir ışık ---------- */
{
  const prof = [[0, -.5], [.2, -.5], [.4, -.3], [.46, 0], [.4, .3], [.2, .5], [.03, .52], [.018, 2.4]].map(p => new THREE.Vector2(...p));
  const g = new THREE.LatheGeometry(prof, small ? 9 : 14), m = new THREE.InstancedMesh(g, patch(new THREE.MeshBasicMaterial(), 'varying float vY;', '', 'vY=position.y;transformed*=smoothstep(0.,1.,clamp(uYear-vS.z,0.,1.))*smoothstep(.15,.7,uNight)*mix(1.,.45,vS.x*(1.-vS.y));', s => {
    s.vertexShader = s.vertexShader.replace('vec3 transformed=position;', 'vS=texelFetch(uState,ivec2(int(aP+.5),0),0);vec3 transformed=position;');
    s.fragmentShader = FH + 'varying float vY;\n' + s.fragmentShader.replace('#include <color_fragment>', 'float d=step(0.,uYear-vS.w);vec3 c=mix(vec3(3.6,1.45,.34),vec3(.95,1.25,1.75),d);c*=.6+.9*exp(-vY*vY*9.);c*=.94+.06*sin(uTime*2.+vS.z*7.);c*=mix(1.,.3,vS.x*(1.-vS.y));diffuseColor.rgb=vY>.51?vec3(.02,.015,.01):c;');
  }), N), o = new THREE.Object3D(), ap = new Float32Array(N);
  for (let i = 0; i < N; i++) { o.position.copy(hang[i]); o.scale.setScalar(P[i].depth < 2 ? .22 : P[i].depth < 3 ? .175 : .14); o.updateMatrix(); m.setMatrixAt(i, o.matrix); ap[i] = i; }
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(ap, 1)); m.frustumCulled = false; scene.add(m);
}

/* ---------- Çimen, papatya, havada uçuşan tohumlar ---------- */
{
  const g = new THREE.BufferGeometry(), w = .0085; g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * .85, .4, .05, w * .85, .4, .05, -w * .55, .75, .17, w * .55, .75, .17, 0, 1, .34], 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]); g.computeVertexNormals();
  const n = small ? 42000 : 95000, mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, envMapIntensity: .4 });
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = 'uniform float uTime;varying float vH;varying vec2 vG;\n' + GLSL_N + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=position;vH=position.y;vG=instanceMatrix[3].xz;float w=n2(vG*.35+uTime*.55)-.4;transformed.z+=w*.55*vH*vH;transformed.y-=abs(w)*.12*vH;')
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal=normalize(normalMatrix*(vec3(0.,1.,0.)+normalize(mat3(instanceMatrix)*normal)*.35));');
    s.fragmentShader = 'uniform float uNight;uniform vec3 uSun;varying float vH;varying vec2 vG;\n' + GLSL_N + s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')
      .replace('#include <color_fragment>', 'float q=n2(vG*.35)*.6+n2(vG*1.7)*.4;diffuseColor.rgb=mix(vec3(.028,.06,.012),mix(vec3(.12,.24,.035),vec3(.27,.31,.07),q),vH);')
      .replace('#include <emissivemap_fragment>', 'float th=max(dot(-normalize(vViewPosition),uSun),0.);totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.5,1.3,.4)*vH*(.1+1.*pow(th,4.))*(1.-uNight);');
  };
  const m = new THREE.InstancedMesh(g, mat, n), o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const a = rr(0, 6.283), r = .55 + 19 * Math.pow(rnd(), .68), x = Math.cos(a) * r, z = Math.sin(a) * r, tall = .16 + .3 * rnd() * rnd() + .1 * Math.sin(x * 1.3) * Math.sin(z * 1.1);
    o.position.set(x, hill(x, z) - .02, z); o.rotation.set(rr(-.2, .2), rr(0, 6.28), rr(-.15, .15)); o.scale.set(1.15 + r * .09, Math.max(.09, tall * Math.min(1, .35 + r * .3)), .3); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
  }
  m.receiveShadow = true; m.frustumCulled = false; scene.add(m); scene.userData.meadow = m;

  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const x = cv.getContext('2d');
  [['#fffdf4', '#f2b51d', 14], ['#f6c22d', '#b86f10', 9]].forEach(([p, c, k], j) => { x.save(); x.translate(64 + j * 128, 64); for (let i = 0; i < k; i++) { x.rotate(Math.PI * 2 / k); x.fillStyle = p; x.beginPath(); x.ellipse(0, -36, 170 / k, 25, 0, 0, 7); x.fill(); } x.fillStyle = c; x.beginPath(); x.arc(0, 0, 15, 0, 7); x.fill(); x.restore(); });
  const ft = new THREE.CanvasTexture(cv); ft.colorSpace = THREE.SRGBColorSpace;
  for (let j = 0; j < 2; j++) {
    const fg = new THREE.PlaneGeometry(1, 1), u = fg.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, u.getX(i) * .5 + j * .5);
    const k = small ? 260 : 460, fm = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ map: ft, alphaTest: .5, side: THREE.DoubleSide, roughness: .9, emissive: '#ffffff', emissiveMap: ft, emissiveIntensity: .22 }), k);
    for (let i = 0; i < k; i++) { const a = rr(0, 6.28) , c = Math.floor(rr(0, 14)), r = 2 + 11 * ((c * .37 + j * .5) % 1) + rr(-1, 1), b = c * 1.7 + rr(-.35, .35), X = Math.cos(b) * r, Z = Math.sin(b) * r; o.position.set(X, hill(X, Z) + rr(.2, .36), Z); o.rotation.set(-1.1 + rr(-.5, .5), a, 0, 'YXZ'); o.scale.setScalar(rr(.05, .085)); o.updateMatrix(); fm.setMatrixAt(i, o.matrix); }
    fm.frustumCulled = false; scene.add(fm); tint.push([fm.material, new THREE.Color(1, 1, 1), new THREE.Color(.16, .2, .32), 'emissive']);
  }
}
{
  const n = 150, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) p.set([rr(-9, 9), rr(.2, 7), rr(-7, 9)], i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uNight: U.uNight, uPx: { value: 1 } },
    vertexShader: 'uniform float uTime,uPx;varying float vF;void main(){vec3 p=position;float s=p.x*3.+p.z;p.x+=sin(uTime*.13+s)*1.2;p.y=mod(p.y+uTime*.06+sin(uTime*.3+s)*.2,7.);p.z+=cos(uTime*.11+s)*1.1;vF=.45+.55*sin(uTime*1.1+s*5.);vec4 v=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*v;gl_PointSize=uPx*(26./-v.z);}',
    fragmentShader: 'uniform float uNight;varying float vF;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,0.,d);gl_FragColor=vec4(mix(vec3(1.4,1.,.5),vec3(1.6,1.5,.4),uNight),a*a*max(vF,0.)*mix(.55,.8,uNight));}'
  });
  const o = new THREE.Points(g, m); o.frustumCulled = false; scene.add(o); U.px = m.uniforms.uPx;
}

/* ---------- Sinema: ışık huzmeleri, parlama, renk ---------- */
let level = 2, comp, shaft, bloom;
{
  comp = new EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 2 : 4 }));
  comp.addPass(new RenderPass(scene, cam));
  bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .3, .75, 1); comp.addPass(bloom);
  shaft = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uC: { value: new THREE.Vector2() }, uAmt: { value: 0 }, uTint: { value: new THREE.Color() } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D tDiffuse;uniform vec2 uC;uniform float uAmt;uniform vec3 uTint;varying vec2 vUv;
      void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;
        if(uAmt>.01){vec2 d=(uC-vUv)*.9/26.;float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);vec2 p=vUv+d*j;float s=0.,w=1.;
          for(int i=0;i<26;i++){p+=d;vec3 q=texture2D(tDiffuse,clamp(p,.002,.998)).rgb;s+=smoothstep(1.5,7.,dot(q,vec3(.3,.5,.2)))*w;w*=.955;}
          c+=uTint*s/26.*uAmt*exp(-length(uC-vUv)*1.6);}
        vec2 v=vUv-.5;c*=1.-dot(v,v)*.75;gl_FragColor=vec4(c,1.);}`
  }); comp.addPass(shaft); comp.addPass(new OutputPass());
}

/* ---------- Gece / gündüz ---------- */
let night = 0, nightGoal = 0;
const C1 = new THREE.Color('#ffce94'), C2 = new THREE.Color('#8fabe0');
function light(k) {
  U.uNight.value = k; sun.color.copy(C1).lerp(C2, k); sun.intensity = lerp(7.5, .55, k); fill.intensity = lerp(1.15, .12, k); scene.environmentIntensity = lerp(.6, .035, k);
  lamp.intensity = 34 * k * Math.min(1, Math.max(.15, (U.uYear.value - START) / 40)); scene.fog.color.copy(DAYFOG).lerp(NIGHTFOG, k); gl.toneMappingExposure = lerp(.8, 1.15, k);
  bloom.strength = lerp(.12, .62, k); shaft.uniforms.uTint.value.setRGB(lerp(1.9, .2, k), lerp(1.2, .25, k), lerp(.5, .4, k));
  for (const [m, a, b, e] of tint) (e ? m.emissive : m.color).copy(a).lerp(b, k).multiplyScalar(e ? lerp(1, .15, k) : 1);
}
$('gece').onclick = () => { nightGoal = nightGoal ? 0 : 1; $('gece').textContent = nightGoal ? 'Gündüz' : 'Gece'; $('gece').setAttribute('aria-pressed', !!nightGoal); document.body.classList.toggle('night', !!nightGoal); if (nightGoal && !playing) tell('Yanan her fener aileden bir kişi. Beyaz ışıklar, aramızdan ayrılanlar.', 6); else if (!playing) hush(); };

/* ---------- Kamera ---------- */
const view = { pos: V(), at: V(), on: false }, home = V(0, 3.6, 0);
let mode = 'all', sel = -1, path = [], shift = { x: 0, y: 0 }, W = 1, H = 1;
function frame(at, dir, R, quick) {
  const room = freeBox(), half = Math.tan(cam.fov * Math.PI / 360), dist = R / (half * Math.min(room.h / H, room.w / H * 1.04));
  view.at.copy(at); view.pos.copy(at).addScaledVector(dir.normalize(), THREE.MathUtils.clamp(dist, 4, 29)); view.pos.y = Math.max(view.pos.y, .9); view.on = true;
  if (quick || calm) { cam.position.copy(view.pos); ctl.target.copy(view.at); view.on = false; }
}
function freeBox() {
  const open = !$('sheet').hidden, r = { w: W, h: H, x: 0, y: 0 };
  if (open && W > 720) { r.w = W - 356; r.x = 178; } else if (open) { const s = $('sheet').offsetHeight; r.h = H - s - 60; r.y = (s - 60) / 2; } else { r.h = H - 172; r.y = 30; }
  return r;
}
const goHome = q => { const d = cam.position.clone().sub(ctl.target); d.y = 0; if (q || d.lengthSq() < 1) d.set(.12, 0, 1); d.normalize(); d.y = -.03; frame(home, d, W > 720 ? 4.75 : 4.3, q); };
function goFamily(i) {
  const pts = under(i).map(k => spot[k]), box = new THREE.Box3().setFromPoints(pts), c = box.getCenter(V()), d = c.clone().setY(0).normalize().add(V(0, .12, 0));
  frame(c, d, Math.max(1.55, box.getSize(V()).length() * .58));
}

/* ---------- Seçim ---------- */
function paint() {
  const fam = mode === 'fam' ? new Set(under(limbOf(sel)).flatMap(i => [i, ...P[i].mates])) : null, way = new Set(path);
  for (let i = 0; i < N; i++) { goal[i * 2] = fam ? (fam.has(i) || P[i].depth < 1 ? 0 : 1) : mode === 'way' ? (way.has(i) ? 0 : 1) : 0; goal[i * 2 + 1] = way.has(i) ? 1 : 0; }
}
const esc = s => Utils.escapeHtml(s);
const face = p => { const u = p.d.photoUrl; return `<em class="${p.gone ? 'g' : ''}">${esc(p.name[0].toLocaleUpperCase('tr'))}${u && /^(https?:|data:image\/)/i.test(u) ? `<img src="${esc(u)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</em>`; };
const item = (i, both) => { const p = P[i]; return `<button data-go="${i}">${face(p)}<span>${esc(both ? pair(p) : p.name)}<small>${esc(life(p))}${both && p.kids.length ? `, ${p.kids.length} çocuk` : ''}</small></span></button>`; };
const age = p => { const a = Utils.calculateAge(p.d.birthDate, p.d.deathDate); return a === null ? '' : p.gone ? `${a} yaşında vefat etti` : `${a} yaşında`; };
function sheet() {
  const p = P[sel], el = $('sheet'), mine = meId === p.id, inTree = meId && IDX[meId] !== undefined; el.hidden = false; document.body.classList.add('open');
  const mates = p.mateOf !== undefined ? [p.mateOf] : p.mates, kids = p.mateOf !== undefined ? P[p.mateOf].kids.filter(k => UPS[P[k].id].includes(p.id)) : p.kids, ups = UPS[p.id].map(x => IDX[x]).filter(x => x !== undefined);
  const facts = [[p.d.birthPlace, 'Doğum yeri'], [p.d.occupation, 'Meslek']].filter(x => x[0]).map(x => `<br>${x[1]}: ${esc(x[0])}`).join('');
  el.innerHTML = `<header><div class="who">${face(p)}<div><h2>${esc(p.full)}</h2><p class="sub">${p.d.nickname ? `“${esc(p.d.nickname)}”<br>` : ''}${esc([life(p), age(p)].filter(Boolean).join(', '))}${facts}</p></div></div><button id="shut" aria-label="Kapat, tüm ağaca dön">Tüm ağaç</button></header>
  ${meId ? `<div class="kin">${mine ? 'Kendin olarak seçili' : 'Sana göre'}<br><b>${mine ? 'Bu sensin' : esc(KIN[p.id] || 'Bağ bulunamadı')}</b>${mode === 'way' ? `<div class="way">${path.map(i => `<span>${esc(P[i].name)}</span>`).join('›')}</div>` : ''}</div>` : '<div class="kin">Kendini bulup “Ben buyum” dersen herkesin sana göre kim olduğu yazar.</div>'}
  <div class="row">${!mine && inTree && mode !== 'way' ? '<button class="main" id="way">Akrabalık yolunu göster</button>' : ''}${mode === 'way' ? '<button class="main" id="fam">Ailesine yaklaş</button>' : ''}${mine ? '' : '<button id="self">Ben buyum</button>'}<a class="btn" href="index.html?kisi=${encodeURIComponent(p.id)}">2B’de aç</a></div>
  ${mates.length ? `<h3>Eşi</h3><div class="list">${mates.map(i => item(i)).join('')}</div>` : ''}${ups.length ? `<h3>Anne babası</h3><div class="list">${ups.map(i => item(i)).join('')}</div>` : ''}${kids.length ? `<h3>Çocukları</h3><div class="list">${kids.map(i => item(i, 1)).join('')}</div>` : ''}`;
  el.scrollTop = 0;
}
function pick(i) {
  stop(); hush(); setYear(NOW); path = []; sel = i; const limb = limbOf(i);
  mode = limb === undefined ? 'trunk' : 'fam'; sheet(); paint(); tagsFor(); if (limb === undefined) goHome(); else goFamily(limb);
}
function showWay() {
  mode = 'way'; path = wayOf(IDX[meId], sel); if (!path.length) return pick(sel); sheet(); paint(); tagsFor();
  const a = spot[path[0]], b = spot[path[path.length - 1]], mid = a.clone().add(b).setY(0);       // iki uca da yandan bak, dallar üst üste binmesin
  const c = V(-(a.z - b.z), 0, a.x - b.x); if (c.lengthSq() < .5) c.copy(mid); if (c.dot(mid) < 0) c.negate(); if (c.lengthSq() < .01) c.set(.4, 0, 1); c.normalize(); c.y = .05;
  const box = new THREE.Box3().setFromPoints([...path.map(i => spot[i]), V(0, 1.4, 0)]); frame(box.getCenter(V()), c, Math.max(2.4, box.getSize(V()).length() * .55));
}
function home0() { mode = 'all'; sel = -1; path = []; $('sheet').hidden = true; document.body.classList.remove('open'); paint(); tagsFor(); goHome(); }
$('sheet').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'shut') home0(); else if (b.id === 'way') showWay(); else if (b.id === 'fam') pick(sel);
  else if (b.id === 'self') { meId = P[sel].id; Kinship.setMe(meId); kinUp(); path = []; if (mode === 'way') mode = limbOf(sel) === undefined ? 'trunk' : 'fam'; sheet(); paint(); tagsFor(); } else pick(+b.dataset.go);
});
const finder = on => { $('find').hidden = !on; $('ara').setAttribute('aria-expanded', on); if (on) $('q').focus(); };
$('ara').onclick = () => finder($('find').hidden);
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!$('find').hidden) finder(false); else if (mode !== 'all') home0(); });

/* ---------- Arama ve kök seçimi ---------- */
const search = () => {
  const q = Utils.normalizeTr($('q').value.trim()), box = $('hits'); if (!q) return box.innerHTML = '';
  const r = Object.values(DB.people).filter(d => Utils.normalizeTr(`${d.firstName || ''} ${d.lastName || ''} ${d.nickname || ''}`).includes(q)).slice(0, 10);
  box.innerHTML = r.map(d => { const up = (UPS[d.id] || []).map(x => DB.people[x].firstName).join(' & '), here = IDX[d.id] !== undefined; return `<button data-id="${esc(d.id)}">${esc(d.firstName)} ${esc(d.lastName)}<small>${up ? esc(up) + ' çocuğu, ' : ''}${esc(Utils.getLifeSpan(d.birthDate, d.deathDate))}${here ? '' : ' (başka ağaçta)'}</small></button>`; }).join('') || '<p>Bu isimde kimse yok.</p>';
};
$('q').addEventListener('input', search);
$('hits').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const id = b.dataset.id; $('q').value = ''; $('hits').innerHTML = ''; finder(false);
  if (IDX[id] !== undefined) return pick(IDX[id]);
  const r = ROOTS.find(x => x.all.has(id)); if (r) location.href = `3b.html?kok=${encodeURIComponent(r.id)}&kisi=${encodeURIComponent(id)}`; else location.href = `index.html?kisi=${encodeURIComponent(id)}`;
});
if (ROOTS.length > 1) {
  $('roots').innerHTML = ROOTS.map(r => { const d = DB.people[r.id]; return `<option value="${esc(r.id)}"${r === ROOT ? ' selected' : ''}>${esc([d, ...uniq(MATES[r.id]).map(s => DB.people[s])].map(x => `${x.firstName || ''} ${x.lastName || ''}`.trim()).join(' & '))} (${r.all.size} kişi)</option>`; }).join('');
  $('rootbox').hidden = false; $('roots').onchange = e => { location.href = '3b.html?kok=' + encodeURIComponent(e.target.value); };
}

/* ---------- Hikâye: yıl ilerledikçe anlatır ---------- */
const by = d => P.filter(p => p.depth === d && p.mateOf === undefined), nums = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
const first = l => l.reduce((a, b) => a.join <= b.join ? a : b), STORY = [[START, `${pair(P[0])}. Her şey bu gövdeyle başladı.`]];
{
  const k1 = by(1), f = first(k1), beat = [];
  STORY.push([f.join, `${f.name} doğdu.` + (k1.length > 1 ? ` Zamanla ${nums[k1.length] || k1.length} kardeş oldular: her kalın dal bir kardeş.` : ' Gövdeden ilk dal uzadı.')]);
  for (let d = 2, l; (l = by(d)).length; d++) beat.push([first(l).join, d === 2 ? `Kardeşlerin çocukları oldu: ${l.length} yeni dal.` : `Yeni kuşak geldi: ${l.length} filiz daha.`]);
  for (const p of [P[0], ...P[0].mates.map(m => P[m])]) if (yearOf(p.d.deathDate) > f.join) beat.push([p.dead, `${p.dead}. ${p.name} aramızdan ayrıldı. Yaprakları artık altın rengi.`]);
  for (const b of beat.sort((a, b) => a[0] - b[0])) if (b[0] < NOW) STORY.push([Math.max(b[0], STORY[STORY.length - 1][0] + 1), b[1]]);
  while (STORY.length > 2 && STORY[STORY.length - 1][0] >= NOW) STORY.pop();
  STORY.push([NOW, `Bu ağaçta bugün ${P.filter(p => !p.gone).length} kişi yaşıyor. Ailesini görmek için bir isme dokunun.`]);
}
let year = NOW, playing = false, chapter = -1, quiet = 0;
const tell = (t, s = 0) => { $('say').textContent = t; $('say').classList.remove('hush'); quiet = s; }, hush = () => { $('say').classList.add('hush'); quiet = 0; };
const ICON = { play: '<svg width="20" height="22" viewBox="0 0 20 22"><path d="M3 1.5v19L19 11z" fill="#1c2114"/></svg>', stop: '<svg width="18" height="20" viewBox="0 0 18 20"><path d="M1 1h5v18H1zM12 1h5v18h-5z" fill="#1c2114"/></svg>' };
function setYear(y) {
  year = y; U.uYear.value = y >= NOW ? NOW + 10 : y; const Y = Math.floor(y); $('range').value = Y; $('yr').textContent = Y;
  $('cnt').textContent = P.filter(p => p.join <= Y && !(p.gone && p.dead <= Y)).length + ' kişi yaşıyor'; shade = 1;
}
let shade = 1;
const stop = () => { playing = false; $('play').innerHTML = ICON.play; $('play').setAttribute('aria-label', 'Hikâyeyi başlat'); };
const play = () => { if (year >= NOW) setYear(START); chapter = -1; playing = true; $('play').innerHTML = ICON.stop; $('play').setAttribute('aria-label', 'Durdur'); };
$('play').onclick = () => { if (playing) { stop(); hush(); } else play(); };
$('range').addEventListener('input', e => { stop(); hush(); setYear(+e.target.value); });

/* ---------- İsimler: ağacın iki yanında, dalına çizgiyle bağlı ---------- */
const tags = new Map(), NS = 'http://www.w3.org/2000/svg';
function tagsFor() {
  let want;
  if (mode === 'all' || mode === 'trunk') want = [...P.filter(p => p.depth <= 0 && p.mateOf === undefined).map(p => p.i), ...P[0].kids];
  else if (mode === 'way') want = uniq(path.map(base));
  else {                                                                                       // kalabalık ailede yalnızca seçilen kişinin çocukları yazılır
    const s = base(sel), l = limbOf(sel), all = under(l); want = all.length <= (W > 720 ? 20 : 13) ? all : uniq([l, ...P[l].kids, ...line(s).filter(x => P[x].depth > 0), ...P[s].kids]);
  }
  for (const [i, t] of tags) if (!want.includes(i)) { t.el.remove(); t.ln.remove(); t.dot.remove(); tags.delete(i); }
  for (const i of want) {
    if (!tags.has(i)) {
      const el = document.createElement('button'), ln = document.createElementNS(NS, 'line'), dot = document.createElementNS(NS, 'circle'); dot.setAttribute('r', 3.2); $('lines').append(ln, dot);
      el.innerHTML = `${face(P[i])}<span></span>`; el.onclick = () => pick(i); $('tags').append(el); tags.set(i, { el, ln, dot, x: 0, y: 0, side: 0, fresh: true });
    }
    const p = P[i], t = tags.get(i), n = P[i].depth > 0 ? new Set(under(i).flatMap(k => [k, ...P[k].mates])).size : 0;
    t.el.lastChild.innerHTML = p.depth > 0 ? esc(p.name) + (mode === 'all' && W > 720 && n > 1 ? `<small>ailesi ${n} kişi</small>` : '') : esc(pair(p));
    t.base = `${p.depth >= 3 || p.depth < 0 || (W <= 720 && (mode === 'fam' ? p.depth === 2 : want.length > 11)) ? 'kid' : ''} ${sel >= 0 && i === base(sel) ? 'on' : ''}`; t.w = 0;
  }
}
const v3 = V();
function place() {
  const open = !$('sheet').hidden, right = W > 720 && open ? W - 356 : W, top = W > 720 ? 76 : 122, bottom = open ? (W > 720 ? H - 24 : H - $('sheet').offsetHeight - 10) : H - (W > 720 ? 215 : 262);
  const sides = [[], []]; v3.set(0, 3, 0).project(cam); const cx = (v3.x + 1) / 2 * W;
  for (const [i, t] of tags) {
    if (!t.w) { t.el.className = t.base; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; }
    v3.copy(spot[i]).project(cam); t.ax = (v3.x + 1) / 2 * W; t.ay = (1 - v3.y) / 2 * H;
    const off = year < P[i].join, gone = P[i].gone && P[i].dead <= year; t.el.className = `${t.base} ${gone ? 'gone' : ''} ${off ? 'off' : ''}`;
    t.ln.setAttribute('class', off || P[i].depth < 1 ? 'off' : ''); t.dot.setAttribute('class', off || P[i].depth < 1 ? 'off' : ''); if (off) { t.fresh = true; continue; }
    if (P[i].depth < 1) { t.tx = t.ax; t.ty = Math.min(t.ay, bottom - t.h / 2 - (P[i].depth ? 0 : 34 * Math.min(1, P.filter(p => p.depth < 0 && p.mateOf === undefined).length))) - P[i].depth * 6; continue; }
    const c = mode === 'fam' ? right / 2 : Math.min(right - 60, Math.max(60, cx)); if (!t.side) t.side = t.ax < c ? -1 : 1; else if ((t.ax - c) * t.side < -34) t.side *= -1;
    sides[t.side < 0 ? 0 : 1].push(t);
  }
  sides.forEach((L, s) => {
    const o = sides[1 - s]; while (L.length > o.length + 3) { L.sort((a, b) => (s ? a.ax - b.ax : b.ax - a.ax)); o.push(L.shift()); }                    // iki yanı dengele
  });
  sides.forEach((L, s) => {
    L.sort((a, b) => a.ay - b.ay); const gap = 5; let need = 0; for (const t of L) { t.ty = THREE.MathUtils.clamp(t.ay, top + t.h / 2, bottom - t.h / 2); need += t.h + gap; }
    for (let k = 1; k < L.length; k++) L[k].ty = Math.max(L[k].ty, L[k - 1].ty + (L[k].h + L[k - 1].h) / 2 + gap);
    if (L.length) { const l = L[L.length - 1]; l.ty = Math.min(l.ty, bottom - l.h / 2); } for (let k = L.length - 2; k >= 0; k--) L[k].ty = Math.min(L[k].ty, L[k + 1].ty - (L[k].h + L[k + 1].h) / 2 - gap);
    const pad = W > 720 ? Math.max(24, right / 2 - H * .62) : 8; for (const t of L) t.tx = s ? right - pad - t.w / 2 : pad + t.w / 2;
  });
  for (const [i, t] of tags) {
    if (year < P[i].join) continue; const k = t.fresh ? 1 : .16; t.x += (t.tx - t.x) * k; t.y += (t.ty - t.y) * k; t.fresh = false;
    t.el.style.transform = `translate(${(t.x - t.w / 2).toFixed(1)}px,${(t.y - t.h / 2).toFixed(1)}px)`;
    if (P[i].depth > 0) { const e = t.ax < t.x ? -1 : 1; const x = t.x + e * t.w / 2, hide = Math.abs(t.ax - t.x) < t.w / 2; for (const [a, b] of [['x1', x], ['y1', t.y], ['x2', t.ax], ['y2', t.ay]]) t.ln.setAttribute(a, b.toFixed(1)); if (hide) t.ln.setAttribute('class', 'off'); t.dot.setAttribute('cx', t.ax.toFixed(1)); t.dot.setAttribute('cy', t.ay.toFixed(1)); }
  }
}

/* ---------- Dokunma: en yakın dal ---------- */
let down = null; const cv = gl.domElement;
cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; view.on = false; finder(false); });
cv.addEventListener('wheel', () => { view.on = false; }, { passive: true });
cv.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || performance.now() - down.t > 500) return;
  let best = -1, bd = 46; const far = cam.position.distanceTo(ctl.target);
  for (const i of mode === 'fam' ? under(limbOf(sel)) : under(0).slice(1)) { if (year < P[i].join) continue; v3.copy(spot[i]); const z = cam.position.distanceTo(v3); v3.project(cam); const d = Math.hypot((v3.x + 1) / 2 * W - e.clientX, (1 - v3.y) / 2 * H - e.clientY) + (z - far) * 1.2; if (d < bd) { bd = d; best = i; } }
  if (best > 0) pick(mode === 'fam' ? best : limbOf(best));
});

/* ---------- Döngü ---------- */
function size() {
  W = innerWidth; H = innerHeight; const r = gl.getPixelRatio(); gl.setSize(W, H, false); comp.setPixelRatio(r); comp.setSize(W, H); bloom.setSize(W * r * .5, H * r * .5);
  U.px.value = r * 3; cam.aspect = W / H; cam.updateProjectionMatrix(); for (const t of tags.values()) t.w = 0;
}
addEventListener('resize', () => { size(); tagsFor(); mode === 'all' || mode === 'trunk' ? goHome() : mode === 'fam' ? goFamily(limbOf(sel)) : showWay(); });
let last = performance.now(), slow = 0, seen = 0, count = 0; const s3 = V();
function tick(now) {
  requestAnimationFrame(tick); const raw = Math.max(0, now - last) / 1000, dt = Math.min(.05, raw); last = now; count++;
  if (++seen > 40 && raw < .5) {                                                                  // yavaş telefonda kaliteyi kademeli düşür
    slow = Math.max(-40, slow + (raw > .034 ? 1 : -1));
    if (slow > 45) { slow = -20; seen = 0; const r = gl.getPixelRatio(); if (r > 1.05) { gl.setPixelRatio(Math.max(1, r * .78)); size(); } else if (level) { level--; scene.userData.meadow.count *= .6; shaft.enabled = level > 1; if (!level) gl.setPixelRatio(.85); size(); } }
  }
  if (!calm) U.uTime.value += dt;
  if (playing) {
    let c = STORY.length - 1; while (c > 0 && year < STORY[c][0]) c--; if (c !== chapter) { chapter = c; tell(STORY[c][1]); }
    const next = STORY[c + 1] ? STORY[c + 1][0] : NOW, span = Math.max(1, next - STORY[c][0]);
    setYear(Math.min(NOW, year + dt * span / 4.4)); if (!view.on && mode === 'all' && !down) ctl.autoRotate = true; if (year >= NOW) { stop(); tell(STORY[STORY.length - 1][1], 7); }
  } else ctl.autoRotate = false;
  ctl.autoRotateSpeed = .55; if (quiet > 0 && (quiet -= dt) <= 0) hush();
  let moved = false; const e = calm ? 1 : 1 - Math.exp(-dt * 5);
  for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const d = goal[i * 2 + k] - S[i * 4 + k]; if (Math.abs(d) > .002) { S[i * 4 + k] += d * e; moved = true; } }
  if (moved) { tex.needsUpdate = true; shade = 1; }
  if (night !== nightGoal) { night += Math.sign(nightGoal - night) * Math.min(Math.abs(nightGoal - night), calm ? 1 : dt / 2.4); light(night * night * (3 - 2 * night)); }
  if (shade && count % 3 === 0) { gl.shadowMap.needsUpdate = true; shade = 0; }
  if (view.on) { const k = 1 - Math.exp(-dt * 2.6); cam.position.lerp(view.pos, k); ctl.target.lerp(view.at, k); if (cam.position.distanceTo(view.pos) < .02) view.on = false; }
  const b = freeBox(), q = calm ? 1 : 1 - Math.exp(-dt * 5); shift.x += (b.x - shift.x) * q; shift.y += (b.y - shift.y) * q;
  cam.setViewOffset(W, H, shift.x, shift.y, W, H); ctl.update(); cam.position.y = Math.max(cam.position.y, .55); cam.updateMatrixWorld();
  U.uSun.value.copy(SUN).transformDirection(cam.matrixWorldInverse);
  s3.copy(SUN).multiplyScalar(150).add(cam.position); const front = -U.uSun.value.z; s3.project(cam);
  shaft.uniforms.uC.value.set(s3.x * .5 + .5, s3.y * .5 + .5); shaft.uniforms.uAmt.value = THREE.MathUtils.smoothstep(front, .25, .8) * (small ? .13 : .55);
  if (level) comp.render(dt); else gl.render(scene, cam);
  place();
  if (count === 3) { window.ready = 1; if (window.kisi !== undefined) pick(window.kisi); $('fail').style.opacity = 0; setTimeout(() => { $('fail').hidden = true; }, 800); if (!calm && window.kisi === undefined) play(); }
}
$('range').min = START; $('range').max = $('range').value = NOW; $('baslik').textContent = CONFIG.FAMILY_NAME; document.title = `${CONFIG.FAMILY_NAME} - 3B Soyağacı`; $('guess').hidden = !GUESS;
size(); light(0); paint(); tagsFor(); setYear(NOW); stop(); goHome(true); shift.y = freeBox().y;
if (want && IDX[want] !== undefined) window.kisi = IDX[want];
requestAnimationFrame(tick);
