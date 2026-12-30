// A VHS-borítók rajza: a kép elöl, a leírás és az alkotók hátul, a gerincen a cím.
import { titleOf } from '../services/tekaLogic';

export const IMG = 'https://image.tmdb.org/t/p';
const FONT = 'Inter, system-ui, sans-serif';
const STRIPES = ['#f2b134', '#e8623a', '#c8327a', '#6b3fd0'];

export function loadImage(path, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `${IMG}/${size}${path}`;
  });
}

function wrap(ctx, text, width) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}
// A legnagyobb betűméret, amivel a szöveg elfér; a méret alján levágja és „…”-ot tesz.
function fitText(ctx, text, { width, height, max, min, weight = 400, lead = 1.3 }) {
  for (let size = max; ; size -= 1) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    const lines = wrap(ctx, text, width);
    const fits = Math.max(1, Math.floor(height / (size * lead)));
    if (lines.length <= fits || size <= min) {
      if (lines.length > fits) {
        lines.length = fits;
        lines[fits - 1] = lines[fits - 1].replace(/.{1,3}$/, '…');
      }
      return { size, lines, lead: size * lead };
    }
  }
}
function vhsMark(ctx, x, y, h, color = '#fff') {
  ctx.save();
  ctx.font = `900 italic ${h}px ${FONT}`;
  const w = ctx.measureText('VHS').width + h * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h * 1.2, h * 0.16);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.textBaseline = 'middle';
  ctx.fillText('VHS', x + h * 0.2, y + h * 0.63);
  ctx.restore();
  return w;
}
// A „VHS” kivágott betűi miatt külön vászonra rajzolunk, és azt tesszük rá.
function stampVhs(ctx, x, y, h, color) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(h * 3.4);
  c.height = Math.ceil(h * 1.3);
  const w = vhsMark(c.getContext('2d'), 0, 0, h, color);
  ctx.drawImage(c, x, y);
  return w;
}

// Elöl: felül a sáv, alatta a teljes plakát (levágás nélkül). img hiányában csak a cím.
export function drawFront(ctx, x, y, w, h, film, color, img) {
  const ph = Math.min(h, w * 1.5);
  const band = h - ph;
  ctx.fillStyle = '#0c0a12';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, band * 0.8);
  STRIPES.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y + band * (0.8 + i * 0.05), w, band * 0.05 + 0.5);
  });
  if (w >= 120) {
    stampVhs(ctx, x + w * 0.05, y + band * 0.2, band * 0.34, '#fff');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${band * 0.24}px ${FONT}`;
    ctx.fillText('DÖMETÉKA', x + w * 0.95, y + band * 0.41);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#fff';
    ctx.fillRect(x + w * 0.05, y + band * 0.24, w * 0.24, band * 0.34);
    ctx.fillRect(x + w * 0.56, y + band * 0.34, w * 0.39, band * 0.15);
  }
  if (img) {
    // a plakát aránya szinte mindig 2:3; az eltérőt kitöltve vágjuk
    const k = Math.max(w / img.width, ph / img.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y + band, w, ph);
    ctx.clip();
    ctx.drawImage(img, x + (w - img.width * k) / 2, y + band + (ph - img.height * k) / 2, img.width * k, img.height * k);
    ctx.restore();
  } else {
    ctx.fillStyle = '#efe9dc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const t = fitText(ctx, titleOf(film), { width: w * 0.84, height: ph * 0.6, max: w * (w < 120 ? 0.12 : 0.14), min: w * (w < 120 ? 0.12 : 0.06), weight: 800, lead: 1.12 });
    t.lines.forEach((l, i) => ctx.fillText(l, x + w / 2, y + band + ph / 2 + (i - (t.lines.length - 1) / 2) * t.lead));
    ctx.textAlign = 'left';
  }
}

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
};
export function frontCanvas(film, color, img) {
  const [c, ctx] = canvas(720, 1280);
  drawFront(ctx, 0, 0, 720, 1280, film, color, img);
  return c;
}

export function spineCanvas(film, color) {
  const [c, ctx] = canvas(1280, 160); // fekve rajzoljuk, a gerincen függőlegesen áll
  ctx.fillStyle = '#100d18';
  ctx.fillRect(0, 0, 1280, 160);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 170, 160);
  STRIPES.forEach((s, i) => {
    ctx.fillStyle = s;
    ctx.fillRect(170 + i * 9, 0, 9, 160);
  });
  stampVhs(ctx, 26, 48, 54, '#fff');
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  const t = fitText(ctx, titleOf(film).toLocaleUpperCase('hu'), { width: 850, height: 130, max: 74, min: 34, weight: 800, lead: 1.05 });
  t.lines.forEach((l, i) => ctx.fillText(l, 234, 82 + (i - (t.lines.length - 1) / 2) * t.lead));
  ctx.font = `600 40px ${FONT}`;
  ctx.fillStyle = '#cfc7e6';
  ctx.textAlign = 'right';
  ctx.fillText(film.year || '', 1250, 82);
  return c;
}

const minutes = (m) => (m ? `${m} perc` : '');
export function backCanvas(film, color, still) {
  const W = 1080;
  const H = 1920;
  const M = 70;
  const [c, ctx] = canvas(W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1a1526');
  bg.addColorStop(1, '#0a0810');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, 26);
  STRIPES.forEach((s, i) => {
    ctx.fillStyle = s;
    ctx.fillRect(0, 26 + i * 7, W, 7);
  });
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  let y = 92;
  if (still) {
    const h = 500;
    const k = Math.max((W - 2 * M) / still.width, h / still.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(M, y, W - 2 * M, h);
    ctx.clip();
    ctx.drawImage(still, W / 2 - (still.width * k) / 2, y + h / 2 - (still.height * k) / 2, still.width * k, still.height * k);
    ctx.restore();
    ctx.strokeStyle = '#f3eee2';
    ctx.lineWidth = 6;
    ctx.strokeRect(M, y, W - 2 * M, h);
    y += h + 26;
  }
  ctx.fillStyle = '#fff';
  const head = fitText(ctx, titleOf(film), { width: W - 2 * M, height: 170, max: 84, min: 44, weight: 900, lead: 1.08 });
  for (const l of head.lines) ctx.fillText(l, W / 2, (y += head.lead));
  y += 16;
  if (film.title_hu && film.title_hu !== film.title) {
    ctx.fillStyle = '#b9b0d0';
    const o = fitText(ctx, film.title, { width: W - 2 * M, height: 46, max: 36, min: 24, weight: 500 });
    ctx.font = `italic ${ctx.font}`;
    ctx.fillText(o.lines[0], W / 2, (y += 38));
    y += 12;
  }
  ctx.fillStyle = '#f2b134';
  const facts = fitText(ctx, [film.year, minutes(film.runtime), (film.genres || []).slice(0, 3).join(', ')].filter(Boolean).join('  ·  '), { width: W - 2 * M, height: 44, max: 32, min: 22, weight: 700 });
  ctx.fillText(facts.lines[0], W / 2, (y += 38));
  y += 34;

  // Alul az alkotók, a maradék hely a leírásé.
  const credits = [
    [film.tv ? 'Alkotó' : 'Rendezte', film.directors],
    ['Írta', film.writers],
    ['Szereplők', (film.cast || []).map((a) => a.name)],
  ].filter(([, v]) => v?.length);
  const footer = H - 176;
  ctx.textAlign = 'left';
  const blocks = credits.map(([k, v]) => ({ k, t: fitText(ctx, v.join(', '), { width: W - 2 * M - 210, height: 120, max: 31, min: 24, weight: 600, lead: 1.24 }) }));
  const credH = blocks.reduce((n, b) => n + b.t.lines.length * b.t.lead + 14, 0);
  const plot = fitText(ctx, film.overview || 'Ehhez a filmhez nincs leírás.', { width: W - 2 * M, height: footer - credH - y - 50, max: 40, min: 23, weight: 400, lead: 1.36 });
  ctx.fillStyle = '#efeaf8';
  for (const l of plot.lines) ctx.fillText(l, M, (y += plot.lead));
  y = footer - credH - 8;
  ctx.fillStyle = color;
  ctx.fillRect(M, y - 14, W - 2 * M, 4);
  for (const b of blocks) {
    ctx.font = `800 24px ${FONT}`;
    ctx.fillStyle = '#f2b134';
    ctx.fillText(b.k.toLocaleUpperCase('hu'), M, y + b.t.lead * 0.95);
    ctx.font = `600 ${b.t.size}px ${FONT}`;
    ctx.fillStyle = '#fff';
    for (const l of b.t.lines) ctx.fillText(l, M + 210, (y += b.t.lead));
    y += 14;
  }
  // lábléc: VHS-jel, PAL, vonalkód
  stampVhs(ctx, M, H - 136, 62, '#fff');
  ctx.fillStyle = '#cfc7e6';
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('PAL · HI-FI', M + 214, H - 108);
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText('Dömetéka · adatok: TMDB', M + 214, H - 74);
  ctx.fillStyle = '#fff';
  ctx.fillRect(W - M - 250, H - 150, 250, 100);
  ctx.fillStyle = '#111';
  let seed = film.tmdb_id || 1;
  for (let x = W - M - 236; x < W - M - 16; ) {
    seed = (seed * 48271) % 2147483647;
    const bar = 2 + (seed % 4) * 2;
    ctx.fillRect(x, H - 140, bar, 80);
    x += bar + 3 + ((seed >> 5) % 3) * 2;
  }
  return c;
}

export function signCanvas(text) {
  const [c, ctx] = canvas(1024, 200);
  const g = ctx.createLinearGradient(0, 0, 0, 200);
  g.addColorStop(0, '#5a35c8');
  g.addColorStop(0.5, '#6f49e0');
  g.addColorStop(1, '#4b2ab0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 200);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#d9ccff';
  ctx.shadowBlur = 9;
  ctx.fillStyle = '#fff';
  const t = fitText(ctx, text.toLocaleUpperCase('hu'), { width: 940, height: 140, max: 112, min: 40, weight: 800, lead: 1 });
  ctx.fillText(t.lines[0], 512, 106);
  return c;
}
