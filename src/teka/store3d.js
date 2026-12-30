// A bejárható 3D videotéka. A fényt a tools/teka/store.py előre kiszámolta (Blender Cycles) egy fénytérképbe,
// ezért futás közben nincs egyetlen fényforrás sem: a látvány valódi szórt fényt mutat, a telefon mégis bírja.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { THEMES, layoutShelves } from '../services/tekaLogic';
import { backCanvas, drawFront, frontCanvas, loadImage, signCanvas, spineCanvas } from './tapeArt';

const BASE = `${import.meta.env?.BASE_URL || '/'}teka/`;
const EYE = 1.6;
// fektetett telefon: a kazetta balra kerül, mellette fér el a szöveg és a gombok (TekaStore)
export const SIDE = '(orientation: landscape) and (max-height: 520px)';
const WALK = 1.9;
const RADIUS = 0.24;
const color = Object.fromEntries(THEMES.map(([id, , c]) => [id, c]));
const label = Object.fromEntries(THEMES.map(([id, l]) => [id, l]));

// A borítók textúratömbben ülnek: cw × ch méretű cellák, rétegenként cols × rows darab.
class CoverArray {
  constructor(gl, cw, ch, count) {
    this.gl = gl;
    this.cw = cw;
    this.ch = ch;
    this.size = 1024;
    this.cols = Math.floor(this.size / cw);
    this.rows = Math.floor(this.size / ch);
    this.layers = Math.ceil(count / (this.cols * this.rows));
    this.capacity = this.layers * this.cols * this.rows;
    this.texture = new THREE.DataArrayTexture(null, this.size, this.size, this.layers);
    Object.assign(this.texture, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
    this.texture.source.dataReady = false; // csak a helyét foglaljuk le, a cellák egyesével töltődnek
    this.canvas = Object.assign(document.createElement('canvas'), { width: cw, height: ch });
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: false });
    this.ctx.imageSmoothingQuality = 'high';
    this.dirty = false;
    this.ready = []; // a kicsinyített szintek elkészülte után futnak
  }
  cell(i) {
    const n = this.cols * this.rows;
    const k = i % n;
    return [(k % this.cols) * this.cw, Math.floor(k / this.cols) * this.ch, Math.floor(i / n)];
  }
  bind(renderer) {
    const { gl } = this;
    renderer.initTexture(this.texture);
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(this.texture).__webglTexture);
  }
  put(renderer, i, draw) {
    const { gl } = this;
    draw(this.ctx, this.cw, this.ch);
    const [x, y, l] = this.cell(i);
    this.bind(renderer);
    // a three saját állapotkezelőjén át, különben a többi textúra fejjel lefelé kerülne fel
    renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, l, this.cw, this.ch, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
    this.dirty = true;
  }
  mipmaps(renderer) {
    if (!this.dirty) return;
    this.bind(renderer);
    this.gl.generateMipmap(this.gl.TEXTURE_2D_ARRAY);
    this.dirty = false;
    this.ready.splice(0).forEach((f) => f());
  }
}

// Egyszerre legfeljebb `width` letöltés; a sor mindig a legfontosabbat adja.
function pool(width) {
  let active = 0;
  let closed = false;
  const jobs = [];
  const pump = () => {
    while (!closed && active < width && jobs.length) {
      const job = jobs.shift();
      active++;
      Promise.resolve(job())
        .catch(() => {})
        .finally(() => {
          active--;
          pump();
        });
    }
  };
  return {
    add: (job) => (jobs.push(job), pump()),
    get idle() {
      return active < width;
    },
    close: () => {
      closed = true;
      jobs.length = 0;
    },
  };
}

export async function createStore(host, films, { onHold, onProgress, onLost }) {
  const [meta, bin, hdr] = await Promise.all([
    fetch(`${BASE}store.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('A téka modellje nem tölthető be.')))),
    fetch(`${BASE}store.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('A téka modellje nem tölthető be.')))),
    new HDRLoader().loadAsync(`${BASE}env.hdr`),
  ]);
  const plan = layoutShelves(films, meta.units);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const gl = renderer.getContext();
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.9;
  renderer.autoClear = false;
  host.appendChild(renderer.domElement);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const loader = new THREE.TextureLoader();
  const loads = [];
  const tex = (name, { srgb = true, repeat = true, aniso = maxAniso } = {}) => {
    const t = loader.load(`${BASE}${name}.webp`, undefined, undefined, () => {});
    loads.push(new Promise((r) => {
      const done = setInterval(() => t.image && (clearInterval(done), r()), 60);
      setTimeout(() => (clearInterval(done), r()), 15000);
    }));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  };
  const light = tex('light', { repeat: false, aniso: 1 });
  Object.assign(light, { channel: 1, flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter });
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  pmrem.dispose();
  hdr.dispose();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02030a);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 40);
  camera.rotation.order = 'YXZ';
  camera.position.set(1.1, EYE, 4.4); // az ajtó előtt, a középső folyosó felé nézve

  // A szórt fény a fénytérképből jön; a környezeti kép csak tükröződést ad, a sötét zugokban arányosan kevesebbet.
  const baked = (m) => {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      prev?.call(m, s, r);
      s.fragmentShader = s.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        THREE.ShaderChunk.lights_fragment_maps
          .replace('irradiance += getIBLIrradiance( geometryNormal );', '')
          .replace('radiance += iblRadiance;', 'radiance += iblRadiance * clamp( dot( irradiance, vec3( 0.12 ) ), 0.0, 1.2 );')
      );
    };
    return m;
  };
  const std = (o) => baked(new THREE.MeshStandardMaterial({ envMap: env, lightMap: light, lightMapIntensity: Math.PI * meta.light, metalness: 0, ...o }));
  const n = (s) => new THREE.Vector2(s, s);
  const materials = {
    carpet: std({ map: tex('carpet'), normalMap: tex('carpet_n', { srgb: false }), normalScale: n(0.9), roughness: 1 }),
    wall: std({ map: tex('wall'), normalMap: tex('wall_n', { srgb: false }), normalScale: n(0.35), roughness: 0.92 }),
    ceiling: std({ map: tex('ceiling'), roughness: 0.96 }),
    wood: std({ map: tex('wood'), normalMap: tex('wood_n', { srgb: false }), normalScale: n(0.4), roughness: 0.42 }),
    counter: std({ map: tex('counter'), roughness: 0.38 }),
    band: std({ color: 0x5a35b0, roughness: 0.5 }),
    black: std({ color: 0x17171a, roughness: 0.42 }),
    metal: std({ color: 0xa5a5a8, roughness: 0.3, metalness: 0.75 }),
    beige: std({ color: 0xb9b09c, roughness: 0.55 }),
    lampoff: std({ color: 0xaaa79f, roughness: 0.35 }),
    bulbglass: std({ color: 0xb03a2e, roughness: 0.08 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.74).multiplyScalar(5) }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.72, 0.4).multiplyScalar(6) }),
    neon: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.55, 1).multiplyScalar(5) }),
    neonblue: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.65, 1).multiplyScalar(4) }),
    night: new THREE.MeshBasicMaterial({ map: tex('night'), color: new THREE.Color(1.5, 1.5, 1.5) }),
  };
  const exitCanvas = Object.assign(document.createElement('canvas'), { width: 384, height: 128 });
  {
    const c = exitCanvas.getContext('2d');
    c.fillStyle = '#0a7a3c';
    c.fillRect(0, 0, 384, 128);
    c.fillStyle = '#eafff0';
    c.font = '800 74px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('KIJÁRAT', 192, 68);
  }
  const canvasTex = (c) => Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: maxAniso });
  materials.exit = new THREE.MeshBasicMaterial({ map: canvasTex(exitCanvas), color: new THREE.Color(1.6, 1.6, 1.6) });

  // Képcsöves tévék: kék „PLAY” kép és a téka filmjeinek jelenetei váltakozva.
  const tv = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
  const tvCtx = tv.getContext('2d');
  const tvTex = canvasTex(tv);
  materials.screen = new THREE.MeshBasicMaterial({ map: tvTex, color: new THREE.Color(1.7, 1.7, 1.8) });
  let still = null;
  const drawTv = (t) => {
    tvCtx.fillStyle = '#1626b8';
    tvCtx.fillRect(0, 0, 320, 240);
    if (still) tvCtx.drawImage(still, 0, 0, still.width, still.height, -53, 0, 427, 240);
    tvCtx.fillStyle = '#fff';
    tvCtx.font = '700 22px ui-monospace, Menlo, monospace';
    tvCtx.fillText('PLAY ►', 22, 40);
    const s = Math.floor(t);
    tvCtx.fillText(`SP ${String(Math.floor(s / 3600)).padStart(1, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, 22, 220);
    tvCtx.fillStyle = 'rgba(0,0,0,.28)';
    for (let y = 0; y < 240; y += 3) tvCtx.fillRect(0, y, 320, 1);
    tvTex.needsUpdate = true;
  };
  drawTv(0);

  // A terem
  for (const [name, p] of Object.entries(meta.parts)) {
    const inter = new THREE.InterleavedBuffer(new Float32Array(bin, p.v[0], p.v[1] * 10), 10);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(inter, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(inter, 3, 3));
    g.setAttribute('uv', new THREE.InterleavedBufferAttribute(inter, 2, 6));
    g.setAttribute('uv1', new THREE.InterleavedBufferAttribute(inter, 2, 8));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.i[0], p.i[1]), 1));
    const mesh = new THREE.Mesh(g, materials[name]);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  const quadGeometry = (qs) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(qs.flatMap((q) => q.p.flat()), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(qs.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(qs.flatMap((q) => q.lm.flat()), 2));
    g.setIndex(qs.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)));
    g.computeVertexNormals();
    return g;
  };
  // Világító feliratok a polcok fölött
  const byTheme = new Map();
  plan.themes.forEach((t, i) => byTheme.set(t, [...(byTheme.get(t) || []), meta.units[i].header]));
  for (const [t, qs] of byTheme) {
    scene.add(new THREE.Mesh(quadGeometry(qs), new THREE.MeshBasicMaterial({ map: canvasTex(signCanvas(t ? label[t] : 'Dömetéka')), color: new THREE.Color(1.5, 1.5, 1.5) })));
  }
  // Üveg az ablakokban és az ajtóban
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a0c12, envMap: env, envMapIntensity: 0.55, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false });
  for (const [a, b, y] of [[-6.4, -1.5, 0.75], [1.5, 6.4, 0.75], [-1, 1, 0.15]]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(b - a, 2.3 - y), glass);
    pane.position.set((a + b) / 2, (2.3 + y) / 2, meta.room[3] + 0.02);
    pane.rotation.y = Math.PI;
    scene.add(pane);
  }
  // A neon fényudvara
  {
    const c = Object.assign(document.createElement('canvas'), { width: 128, height: 64 });
    const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 32, 2, 64, 32, 62);
    g.addColorStop(0, 'rgba(168,92,255,.2)');
    g.addColorStop(0.5, 'rgba(140,70,255,.07)');
    g.addColorStop(1, 'rgba(120,50,255,0)');
    x.fillStyle = g;
    x.setTransform(1, 0, 0, 0.5, 0, 16);
    x.fillRect(0, -32, 128, 128);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.5), new THREE.MeshBasicMaterial({ map: canvasTex(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(meta.room[1] - 0.09, 2.17, 4.17);
    glow.rotation.y = -Math.PI / 2;
    scene.add(glow);
  }

  // --- kazetták ---
  const [TW, TH, TD] = meta.tape;
  const FW = 0.108;
  const FH = 0.192;
  const count = plan.places.length;
  const body = new RoundedBoxGeometry(TW, TH, TD, 1, 0.0035);
  body.deleteAttribute('uv');
  body.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(body.attributes.position.count * 2), 2));
  body.setAttribute('aFace', new THREE.Float32BufferAttribute(new Float32Array(body.attributes.position.count), 1));
  const face = new THREE.PlaneGeometry(FW, FH).translate(0, 0, TD / 2 + 0.0004).toNonIndexed();
  face.setAttribute('aFace', new THREE.Float32BufferAttribute(new Float32Array(6).fill(1), 1));
  const tapeGeometry = mergeGeometries([body.index ? body.toNonIndexed() : body, face]);
  const low = new CoverArray(gl, 64, 113, Math.max(1, count));
  const near = new CoverArray(gl, 170, 302, 234);
  const aLow = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const aNear = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(-1), 3);
  const aLmA = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const aLmB = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  tapeGeometry.setAttribute('aLow', aLow);
  tapeGeometry.setAttribute('aNear', aNear);
  tapeGeometry.setAttribute('aLmA', aLmA);
  tapeGeometry.setAttribute('aLmB', aLmB);
  const tapeMaterial = new THREE.MeshStandardMaterial({ envMap: env, lightMap: light, lightMapIntensity: Math.PI * meta.light, roughness: 0.3, metalness: 0 });
  tapeGeometry.setAttribute('uv1', tapeGeometry.attributes.uv);
  tapeMaterial.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLow: { value: low.texture }, uNear: { value: near.texture }, uCell: { value: new THREE.Vector4(low.cw, low.ch, near.cw, near.ch) } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aFace; attribute vec3 aLow; attribute vec3 aNear; attribute vec4 aLmA; attribute vec2 aLmB;
        varying float vFace; flat varying vec3 vLow; flat varying vec3 vNear; varying vec2 vCover;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vFace = aFace; vLow = aLow; vNear = aNear; vCover = vec2( uv.x, 1.0 - uv.y );
        vLightMapUv = aLmA.xy + aLmA.zw * ( position.x / ${TW.toFixed(4)} + 0.5 ) + aLmB * ( position.y / ${TH.toFixed(4)} + 0.5 );`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray uLow; uniform sampler2DArray uNear; uniform vec4 uCell;
        varying float vFace; flat varying vec3 vLow; flat varying vec3 vNear; varying vec2 vCover;`)
      .replace('#include <map_fragment>', `
        vec2 dx = dFdx( vCover ), dy = dFdy( vCover );
        if ( vFace > 0.5 ) {
          vec2 c = clamp( vCover, vec2( 0.012 ), vec2( 0.988 ) );
          diffuseColor.rgb = vNear.z >= 0.0
            ? textureGrad( uNear, vec3( ( vNear.xy + c * uCell.zw ) / 1024.0, vNear.z ), dx * uCell.zw / 1024.0, dy * uCell.zw / 1024.0 ).rgb
            : textureGrad( uLow, vec3( ( vLow.xy + c * uCell.xy ) / 1024.0, vLow.z ), dx * uCell.xy / 1024.0, dy * uCell.xy / 1024.0 ).rgb;
        } else diffuseColor.rgb = vec3( 0.012 );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFace > 0.5 ? 0.2 : 0.42;');
  };
  baked(tapeMaterial);
  const tapes = new THREE.InstancedMesh(tapeGeometry, tapeMaterial, count);
  tapes.frustumCulled = false;
  const rowsOf = new Map();
  meta.rows.forEach((r) => rowsOf.set(r.unit, [r, ...(rowsOf.get(r.unit) || [])])); // felülről lefelé
  const items = [];
  const V = (a) => new THREE.Vector3(...a);
  const up = new THREE.Vector3(0, 1, 0);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const M = new THREE.Matrix4();
  plan.places.forEach((p, i) => {
    const row = rowsOf.get(p.unit)[p.row];
    const right = V(row.r);
    const nrm = V(row.n);
    const upv = nrm.clone().cross(right);
    const s = 0.014 + p.x * 0.972;
    const pos = V(row.o).addScaledVector(right, s + rand() * 0.0015).addScaledVector(upv, TH / 2 + 0.001).addScaledVector(nrm, -TD / 2 + rand() * 0.002);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, upv, nrm)).multiply(new THREE.Quaternion().setFromAxisAngle(up, rand() * 0.035));
    M.compose(pos, q, new THREE.Vector3(1, 1, 1));
    tapes.setMatrixAt(i, M);
    const at = (x) => (x - 0.014) / 0.972;
    const [a, b, , d] = row.lm;
    const t0 = Math.max(0, at(s - TW / 2));
    const t1 = Math.min(1, at(s + TW / 2));
    aLmA.setXYZW(i, a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, (b[0] - a[0]) * (t1 - t0), (b[1] - a[1]) * (t1 - t0));
    aLmB.setXY(i, d[0] - a[0], d[1] - a[1]);
    aLow.setXYZ(i, ...low.cell(i));
    items.push({ film: p.film, theme: plan.themes[p.unit], pos, q, nrm, matrix: M.clone(), slot: -1, low: false });
  });
  scene.add(tapes);

  // --- borítók letöltése ---
  const downloads = pool(10);
  const uploads = [];
  const put = (arr, i, item, img, after) => uploads.push(() => {
    arr.put(renderer, i, (ctx, w, h) => drawFront(ctx, 0, 0, w, h, item.film, color[item.theme], img));
    if (after) arr.ready.push(after);
  });
  // Amíg a kép nem jön meg, a cím látszik a borítón.
  items.forEach((it, i) => low.put(renderer, i, (ctx, w, h) => drawFront(ctx, 0, 0, w, h, it.film, color[it.theme], null)));
  low.mipmaps(renderer);
  const dist = (it) => it.pos.distanceToSquared(camera.position);
  let lowDone = 0;
  const lowQueue = items.map((_, i) => i).sort((a, b) => dist(items[a]) - dist(items[b]));
  const nextLow = () => {
    const i = lowQueue.shift();
    if (i === undefined) return;
    const it = items[i];
    downloads.add(async () => {
      try {
        if (it.film.poster) put(low, i, it, await loadImage(it.film.poster, 'w92'));
      } finally {
        onProgress?.(++lowDone, items.length);
        nextLow();
      }
    });
  };
  for (let i = 0; i < 8; i++) nextLow();

  const slots = Array.from({ length: near.capacity }, () => ({ item: -1, used: 0 }));
  let tick = 0;
  const failedNear = new Set();
  const updateNear = () => {
    tick++;
    lowQueue.sort((a, b) => dist(items[a]) - dist(items[b]));
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const want = [];
    items.forEach((it, i) => {
      const v = it.pos.clone().sub(camera.position);
      const d = v.length();
      if (d > 3.6 || v.dot(it.nrm) > 0 || !it.film.poster || failedNear.has(i)) return;
      want.push([d - (v.dot(fwd) / d) * 1.2, i]);
    });
    want.sort((a, b) => a[0] - b[0]);
    let started = 0;
    for (const [, i] of want.slice(0, near.capacity)) {
      const it = items[i];
      if (it.slot >= 0) {
        slots[it.slot].used = tick;
        continue;
      }
      if (started >= 6) continue;
      const s = slots.reduce((m, x, k) => (x.used < slots[m].used ? k : m), 0);
      if (slots[s].used === tick) break;
      if (slots[s].item >= 0) {
        items[slots[s].item].slot = -1;
        aNear.setXYZ(slots[s].item, -1, -1, -1);
        aNear.needsUpdate = true;
      }
      slots[s] = { item: i, used: tick };
      it.slot = s;
      started++;
      downloads.add(async () => {
        const img = await loadImage(it.film.poster, 'w185').catch(() => null);
        if (!img) return failedNear.add(i);
        if (slots[s].item !== i) return undefined;
        return put(near, s, it, img, () => {
          if (slots[s].item !== i) return;
          aNear.setXYZ(i, ...near.cell(s));
          aNear.needsUpdate = true;
        });
      });
    }
  };

  // Plakátok a falon és a polcvégeken: a közeli polc témájából
  const withPoster = items.filter((x) => x.film.poster);
  meta.posters.forEach((q) => {
    const mat = std({ color: 0x15131c, roughness: 0.14 });
    scene.add(new THREE.Mesh(quadGeometry([q]), mat));
    if (!withPoster.length) return;
    const at = V(q.p[0]);
    const close = withPoster.filter((x) => x.pos.distanceTo(at) < 2.4);
    const from = close.length ? close : withPoster;
    const { film } = from[Math.floor(Math.random() * from.length)];
    downloads.add(async () => {
      const img = await loadImage(film.poster, 'w342');
      const t = new THREE.Texture(img);
      Object.assign(t, { colorSpace: THREE.SRGBColorSpace, anisotropy: maxAniso, needsUpdate: true });
      mat.map = t;
      mat.color.set(0xffffff);
      mat.needsUpdate = true;
    });
  });
  const nextStill = () => {
    const c = items.filter((x) => x.film.backdrop);
    if (c.length) loadImage(c[Math.floor(Math.random() * c.length)].film.backdrop, 'w300').then((i) => (still = i), () => {});
  };

  // --- a kézbe vett kazetta: külön jelenet, saját lámpákkal ---
  const handScene = new THREE.Scene();
  handScene.environment = env;
  handScene.environmentIntensity = 0.6;
  const key = new THREE.DirectionalLight(0xfff0dc, 1.7);
  handScene.add(key, key.target);
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 } },
    vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: 'varying vec2 p; uniform float k; void main(){ gl_FragColor = vec4( 0.005, 0.004, 0.012, k * ( 0.62 + 0.3 * dot( p, p ) * 0.5 ) ); }',
  }));
  veil.frustumCulled = false;
  const veilScene = new THREE.Scene().add(veil);
  const hand = new THREE.Group();
  handScene.add(hand);
  const plastic = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.36, normalMap: tex('grain_n', { srgb: false }), normalScale: n(0.12) });
  hand.add(new THREE.Mesh(new RoundedBoxGeometry(TW, TH, TD, 5, 0.0042), plastic));
  // a tok nyitott oldalának pereme
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.0006, TH * 0.94, 0.0012), new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.9 }));
  lip.position.x = TW / 2;
  hand.add(lip);
  const sleeve = () => new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.12 });
  const side = (w, h, rot, p) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sleeve());
    m.rotation.set(...rot);
    m.position.set(...p);
    hand.add(m);
    return m;
  };
  const E = 0.0004;
  const front = side(FW, FH, [0, 0, 0], [0, 0, TD / 2 + E]);
  const back = side(FW, FH, [0, Math.PI, 0], [0, 0, -TD / 2 - E]);
  const spine = side(FH, TD * 0.8, [0, -Math.PI / 2, Math.PI / 2, 'YXZ'], [-TW / 2 - E, 0, 0]);
  spine.rotation.set(0, -Math.PI / 2, -Math.PI / 2, 'YXZ');
  hand.visible = false;

  let held = null; // { i, from:{pos,q}, t, yaw, pitch, targetYaw, targetPitch, leaving }
  const skin = (mesh, c) => {
    mesh.material.map?.dispose();
    mesh.material.map = canvasTex(c);
    mesh.material.needsUpdate = true;
  };
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const isBack = () => Math.round(held.targetYaw / Math.PI) % 2 !== 0;
  const take = (i) => {
    const it = items[i];
    held = { i, t: 0, yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, leaving: false };
    const { film } = it;
    const c = color[it.theme];
    skin(front, frontCanvas(film, c, null));
    skin(back, backCanvas(film, c, null));
    skin(spine, spineCanvas(film, c));
    const still0 = held;
    const alive = () => held === still0;
    if (film.poster) {
      loadImage(film.poster, 'w185').then((img) => alive() && !still0.sharp && skin(front, frontCanvas(film, c, img)), () => {});
      loadImage(film.poster, 'w780').then((img) => alive() && ((still0.sharp = true), skin(front, frontCanvas(film, c, img))), () => {});
    }
    if (film.backdrop) loadImage(film.backdrop, 'w780').then((img) => alive() && skin(back, backCanvas(film, c, img)), () => {});
    tapes.setMatrixAt(i, zero);
    tapes.instanceMatrix.needsUpdate = true;
    hand.visible = true;
    walkTo = null;
    onHold(film, false);
  };
  const putBack = () => {
    if (held && !held.leaving) {
      held.leaving = true;
      onHold(null, false);
    }
  };
  const flip = () => {
    if (!held || held.leaving) return;
    held.targetYaw = (Math.round(held.targetYaw / Math.PI) + 1) * Math.PI;
    held.targetPitch = 0;
    onHold(items[held.i].film, isBack());
  };

  // --- mozgás ---
  const keys = new Set();
  const stick = { x: 0, y: 0 };
  let yaw = 0;
  let pitch = -0.03;
  let walkTo = null;
  let bob = 0;
  const vel = new THREE.Vector2();
  const [x0, x1, z0, z1] = meta.room;
  const blocked = (x, z) => x < x0 + RADIUS || x > x1 - RADIUS || z < z0 + RADIUS || z > z1 - RADIUS || meta.colliders.some(([a, b, c, d]) => x > a - RADIUS && x < b + RADIUS && z > c - RADIUS && z < d + RADIUS);
  const move = (dx, dz) => {
    const p = camera.position;
    let moved = false;
    if (!blocked(p.x + dx, p.z)) (p.x += dx), (moved = moved || Math.abs(dx) > 1e-5);
    if (!blocked(p.x, p.z + dz)) (p.z += dz), (moved = moved || Math.abs(dz) > 1e-5);
    return moved;
  };

  const el = renderer.domElement;
  el.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;cursor:grab';
  const ray = new THREE.Raycaster();
  ray.far = 14;
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drag = null;
  const tap = (e) => {
    const r = el.getBoundingClientRect();
    const at = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(at, camera);
    if (held) {
      const hit = !held.leaving && ray.intersectObject(hand, true).length;
      if (hit) flip();
      else putBack();
      return;
    }
    const hits = ray.intersectObjects(scene.children, false);
    const first = hits.find((h) => h.object.material !== glass && h.object.material.blending !== THREE.AdditiveBlending);
    if (first?.object === tapes && first.distance < 5.5) return take(first.instanceId);
    if (e.pointerType !== 'mouse') return; // érintésnél csak a bal oldali kör visz, a jobb ujj csak néz
    const p = new THREE.Vector3();
    if (first?.object === tapes) walkTo = new THREE.Vector2(items[first.instanceId].pos.x + items[first.instanceId].nrm.x * 0.95, items[first.instanceId].pos.z + items[first.instanceId].nrm.z * 0.95);
    else if (first?.object.name === 'carpet' && ray.ray.intersectPlane(floor, p)) walkTo = new THREE.Vector2(p.x, p.z);
  };
  const onDown = (e) => {
    if (drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), far: false };
    el.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 9) drag.far = true;
    if (!drag.far) return;
    if (held) {
      held.targetYaw += dx * 0.011;
      held.targetPitch = THREE.MathUtils.clamp(held.targetPitch + dy * 0.008, -1.3, 1.3);
    } else {
      // ujjal egérszerűen: jobbra húzva jobbra, felfelé húzva felfelé néz; egérrel a képet húzzuk
      const k = e.pointerType === 'mouse' ? 0.0034 : -0.006;
      yaw += dx * k;
      pitch = THREE.MathUtils.clamp(pitch + dy * k, -1.15, 1.0);
    }
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasTap = !drag.far && performance.now() - drag.t < 450;
    drag = null;
    if (wasTap && e.type === 'pointerup') tap(e);
    // elengedéskor a kazetta a közelebbi oldalára áll
    else if (held && !held.leaving) {
      held.targetYaw = Math.round(held.targetYaw / Math.PI) * Math.PI;
      held.targetPitch = 0;
      onHold(items[held.i].film, isBack());
    }
  };
  const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  const onKey = (e) => {
    if (e.type === 'keyup') return void keys.delete(e.code);
    if (MOVE[e.code]) {
      keys.add(e.code);
      e.preventDefault();
    } else if (e.code === 'KeyF' && held) flip();
    if (e.shiftKey) keys.add('run');
    else keys.delete('run');
  };
  const blur = () => keys.clear();
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', blur);
  const lost = (e) => {
    e.preventDefault();
    onLost?.();
  };
  el.addEventListener('webglcontextlost', lost);

  let lying = false;
  const resize = () => {
    lying = window.matchMedia(SIDE).matches;
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // álló telefonon szélesebb függőleges látószög, hogy a polcsor is beleférjen
    camera.fov = h > w ? 74 : 60;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ease = (t) => 1 - (1 - t) ** 3;
  const holdPos = new THREE.Vector3();
  const holdQ = new THREE.Quaternion();
  const e1 = new THREE.Euler();
  let last = performance.now();
  let clock = 0;
  let slow = 0;
  let sinceNear = 1;
  let sinceTv = 1;
  let sinceStill = 7;
  let sinceMip = 0;
  let raf = 0;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, raw);
    last = now;
    clock += dt;
    // Ha tartósan lassú, kisebb felbontás (a 3D ettől még folyamatos).
    slow = raw > 0.028 && raw < 0.5 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 45 && ratio > 1) {
      ratio = Math.max(1, ratio - 0.25);
      renderer.setPixelRatio(ratio);
      resize();
      slow = 0;
    }

    if (!held) {
      let ix = stick.x;
      let iy = stick.y;
      for (const k of keys) if (MOVE[k]) (ix += MOVE[k][0]), (iy += MOVE[k][1]);
      const len = Math.hypot(ix, iy);
      if (len > 1) (ix /= len), (iy /= len);
      const speed = WALK * (keys.has('run') ? 1.8 : 1);
      let vx = (ix * Math.cos(yaw) - iy * Math.sin(yaw)) * speed;
      let vz = (-ix * Math.sin(yaw) - iy * Math.cos(yaw)) * speed;
      if (len > 0.05) walkTo = null;
      else if (walkTo) {
        const dx = walkTo.x - camera.position.x;
        const dz = walkTo.y - camera.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.08) walkTo = null;
        else {
          const v = Math.min(2.6, d * 3 + 0.3);
          vx = (dx / d) * v;
          vz = (dz / d) * v;
        }
      }
      const a = 1 - Math.exp(-dt * 11);
      vel.x += (vx - vel.x) * a;
      vel.y += (vz - vel.y) * a;
      const moved = move(vel.x * dt, vel.y * dt);
      if (walkTo && !moved) walkTo = null;
      bob += vel.length() * dt * 4.6;
    } else vel.set(0, 0);
    camera.position.y = EYE + (calm ? 0 : Math.sin(bob) * 0.011 * Math.min(1, vel.length()));
    camera.rotation.set(pitch, yaw, 0);
    camera.updateMatrixWorld();

    if (held) {
      const it = items[held.i];
      held.t = THREE.MathUtils.clamp(held.t + ((held.leaving ? -1 : 1) * dt) / (calm ? 0.01 : 0.62), 0, 1);
      const a = 1 - Math.exp(-dt * 10);
      if (held.leaving) (held.targetYaw = Math.round(held.targetYaw / (2 * Math.PI)) * 2 * Math.PI), (held.targetPitch = 0);
      held.yaw += (held.targetYaw - held.yaw) * a;
      held.pitch += (held.targetPitch - held.pitch) * a;
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      const d = Math.max(TH / 2 / (tan * (lying ? 0.88 : 0.7)), TW / 2 / (tan * camera.aspect * 0.88)) + TD / 2;
      const x = lying ? -0.4 * d * tan * camera.aspect : 0;
      const k = ease(held.t);
      const sway = calm ? 0 : Math.sin(clock * 1.1) * 0.02;
      holdPos.set(x, lying ? 0 : d * tan * 0.07, -d).applyMatrix4(camera.matrixWorld);
      holdQ.copy(camera.quaternion).multiply(new THREE.Quaternion().setFromEuler(e1.set(held.pitch + sway * 0.5, held.yaw + sway - Math.atan(x / d), 0, 'XYZ')));
      hand.position.lerpVectors(it.pos, holdPos, k).addScaledVector(it.nrm, Math.sin(k * Math.PI) * 0.12);
      hand.quaternion.slerpQuaternions(it.q, holdQ, k);
      key.position.set(-0.35, 0.5, 0.25).applyMatrix4(camera.matrixWorld);
      key.target.position.copy(holdPos);
      veil.material.uniforms.k.value = k;
      if (held.leaving && held.t === 0) {
        tapes.setMatrixAt(held.i, it.matrix);
        tapes.instanceMatrix.needsUpdate = true;
        hand.visible = false;
        held = null;
      }
    }

    for (let i = 0; i < 5 && uploads.length; i++) uploads.shift()();
    sinceMip += dt;
    if (sinceMip > 0.25) {
      sinceMip = 0;
      low.mipmaps(renderer);
      near.mipmaps(renderer);
    }
    sinceNear += dt;
    if (sinceNear > 0.3) {
      sinceNear = 0;
      updateNear();
    }
    sinceTv += dt;
    if (sinceTv > 1) {
      sinceTv = 0;
      drawTv(clock);
    }
    sinceStill += dt;
    if (sinceStill > 7) {
      sinceStill = 0;
      nextStill();
    }

    renderer.clear();
    renderer.render(scene, camera);
    if (held) {
      renderer.clearDepth();
      renderer.render(veilScene, camera);
      // a borító színei maradjanak hűek (az AgX fakítaná)
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.render(handScene, camera);
      renderer.toneMapping = THREE.AgXToneMapping;
    }
  };

  await Promise.all(loads);
  raf = requestAnimationFrame(frame);

  return {
    left: plan.left,
    flip,
    putBack,
    stick,
    // csak ellenőrzéshez (képernyőképek)
    debug: { camera, look: (y, p) => ((yaw = y), (pitch = p)), take, items, renderer, stats: () => ({ uploads: uploads.length, lowDone, ratio }) },
    dispose() {
      cancelAnimationFrame(raf);
      downloads.close();
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', blur);
      el.removeEventListener('webglcontextlost', lost);
      for (const s of [scene, handScene, veilScene]) {
        s.traverse((o) => {
          o.geometry?.dispose();
          for (const m of [].concat(o.material || [])) {
            for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
            m.dispose();
          }
        });
      }
      low.texture.dispose();
      near.texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    },
  };
}
