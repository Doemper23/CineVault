// „Mennyire ideális a fájl a setupomhoz?” – a felhasználó lánca:
// Samsung QE65Q7F (4K, HDR10/HDR10+/HLG, nincs Dolby Vision, nincs DTS-átengedés)
// ← Apple TV 4K + Infuse → TV → HDMI ARC → Sony HT-S40R (5.1, csak Dolby Digital és 2 csatornás LPCM).
// Következmény: a hang a hangprojektorra mindenképp legfeljebb Dolby Digital 5.1-ként jut el,
// ezért a hangnál csak a csatornaszám számít; a képnél a 4K + HDR10/HDR10+ az ideális.

export const SETUP_NAME = 'Samsung Q7F + Apple TV 4K + Sony HT-S40R';

const HDR_OK = new Set(['HDR10', 'HDR10+', 'HLG', 'Dolby Vision + HDR10', 'Dolby Vision + HDR10+', 'Dolby Vision + HLG', 'HDR']);

// tier: 'ideal' | 'ok' | 'poor'; issues: rövid okok (rontanak), notes: tájékoztatás (nem rontanak).
export function setupFit(src) {
  if (!src?.raw || !src.video) return { tier: 'poor', issues: src?.replaceReasons || ['nincs fájladat'], notes: [] };
  const issues = [];
  const notes = [];
  let tier = 'ideal';
  const down = (t) => {
    if (t === 'poor' || (t === 'ok' && tier === 'ideal')) tier = t;
  };

  // Ami a meglévő cserére-jelölési szabályokba ütközik (SD, 720p, elavult kódek/konténer, alacsony bitráta).
  if (src.replaceReasons?.length) {
    issues.push(...src.replaceReasons);
    down('poor');
  }

  const res = src.raw.resKey;
  if (res === '1080p') {
    issues.push('1080p – a TV felskálázza');
    down('ok');
  }

  const range = src.video.range;
  if (range === 'Dolby Vision') {
    issues.push('csak Dolby Vision – a TV nem ismeri, a színek hibásak lehetnek');
    down('ok');
  } else if (range === 'SDR' && res === '4K') {
    issues.push('4K, de SDR (nincs HDR)');
    down('ok');
  } else if (range && range.startsWith('Dolby Vision +')) {
    notes.push(`a TV ${range.replace('Dolby Vision + ', '')}-ként játssza`);
  }

  const codec = src.raw.codecKey;
  if (codec === 'av1' || codec === 'vp9') {
    issues.push(`${codec.toUpperCase()} – az Apple TV nem gyorsítja hardveresen, akadhat`);
    down('ok');
  } else if ((codec === 'h264' || codec === 'avc') && res === '4K') {
    issues.push('4K H.264 – HEVC-ben kisebb lenne');
    down('ok');
  }

  const ch = src.raw.maxChannels || 0;
  if (ch > 0 && ch < 6) {
    issues.push(ch === 1 ? 'csak monó hang' : 'csak sztereó hang');
    down('ok');
  }
  if (src.raw.lossless || src.raw.immersive) {
    notes.push('veszteségmentes/Atmos hang: a hangprojektor csak Dolby Digital 5.1-et kap');
  }

  return { tier, issues, notes };
}

export const TIER_LABEL = {
  ideal: 'Ideális a setupodhoz',
  ok: 'Jó, de nem ideális',
  poor: 'Csere ajánlott',
};

// Pontok szempontonként; a nagyobb a jobb ezen a rendszeren. A hangnál csak a csatornaszám számít, a formátum nem.
function points(src) {
  const { raw, video } = src;
  const mbps = (raw.videoBps || raw.totalBps) / 1e6;
  const efficient = ['hevc', 'h265', 'av1', 'vp9'].includes(raw.codecKey);
  return {
    res: { '4K': 40, '1080p': 25, '720p': 10 }[raw.resKey] || 0,
    range: HDR_OK.has(video.range) ? (video.range.includes('HDR10+') ? 11 : 10) : video.range === 'Dolby Vision' ? -12 : 0,
    codec: (['av1', 'vp9'].includes(raw.codecKey) ? -8 : 0) - 8 * src.replaceReasons.filter((r) => r.startsWith('elavult')).length,
    sound: raw.maxChannels >= 6 ? 6 : raw.maxChannels === 1 ? -2 : 0,
    bitrate: mbps > 0 ? Math.min(8, Math.max(0, 3 * Math.log2((mbps * (efficient ? 1.6 : 1)) / 4))) : 0,
  };
}
const WORSE = {
  res: (s) => `kisebb felbontás (${s.raw.resKey})`,
  range: (s) => (s.video.range === 'Dolby Vision' ? 'csak Dolby Vision, amit a TV nem ismer' : s.raw.hdr ? `gyengébb HDR (${s.video.range})` : 'nincs HDR'),
  codec: (s) => `rosszabbul játszható kódek vagy konténer (${[s.video.codec, s.container].filter(Boolean).join(', ')})`,
  sound: () => 'nincs 5.1-es hang',
  bitrate: () => 'alacsonyabb bitráta',
};
const folderOf = (p) => String(p || '').replace(/[\\/][^\\/]*$/, '');

// Ugyanannak a filmnek a fájljai közül melyik maradjon? Fájlonként { verdict: 'keep' | 'delete' | 'check', why, warnings }.
// 'check': a javaslat szerint ez a felesleges, de törlés előtt meg kell nézni. A törlés végleges, ezért kétség esetén ez jár.
export function adviseDuplicates(sources, separateItems = false) {
  const readable = sources.filter((s) => s?.video);
  const longest = Math.max(0, ...readable.map((s) => s.minutes || 0));
  const scored = readable.map((s) => {
    const p = points(s);
    // A töredék hosszú fájl minta vagy félbemaradt letöltés.
    return { s, p, sum: Object.values(p).reduce((a, b) => a + b, 0) - (s.minutes && s.minutes < longest / 2 ? 100 : 0) };
  });
  scored.sort((a, b) => (Math.abs(b.sum - a.sum) >= 0.5 ? b.sum - a.sum : (a.s.raw.sizeBytes || 0) - (b.s.raw.sizeBytes || 0)));
  const best = scored[0];
  const langs = (s) => new Set(s.audio.filter((a) => !a.commentary && a.language).map((a) => a.language));

  return sources.map((s) => {
    if (!s || s.missing) return { verdict: 'check', why: 'A fájl adatai még nem töltődtek be.', warnings: [] };
    if (!s.video) return { verdict: 'check', why: `${s.replaceReasons[0]}.`, warnings: [best ? 'Ha a letöltés már befejeződött, és a film nem indul el, ez a törölhető.' : 'Egyik fájl sem olvasható, ezért még egyiket se töröld.'] };
    if (s === best.s) return { verdict: 'keep', why: setupFit(s).tier === 'ideal' ? 'Ideális a setupodhoz.' : 'A meglévők közül ez a legjobb a setupodhoz.', warnings: [] };
    const mine = scored.find((x) => x.s === s).p;
    const worse = Object.keys(WORSE).filter((k) => best.p[k] - mine[k] >= 0.5).map((k) => WORSE[k](s));
    const warnings = [];
    if (s.path && s.path === best.s.path) warnings.push('Ugyanaz a fájl szerepel kétszer: a törlés a megtartandót is elvinné.');
    else if (separateItems && s.path && folderOf(s.path) === folderOf(best.s.path)) warnings.push('Egy mappában van a megtartandóval: a Jellyfin a mappát is törölheti.');
    const only = [...langs(s)].filter((l) => !langs(best.s).has(l));
    if (only.length) warnings.push(`Csak ebben van ${only.join(', ')} hang.`);
    if (s.subtitleLanguages.includes('magyar') && !best.s.subtitleLanguages.includes('magyar')) warnings.push('Csak ebben van magyar felirat.');
    const diff = s.minutes && best.s.minutes ? s.minutes - best.s.minutes : 0;
    if (Math.abs(diff) > 3) warnings.push(`${Math.abs(diff)} perccel ${diff > 0 ? 'hosszabb' : 'rövidebb'}: más vágás vagy más film lehet.`);
    return { verdict: warnings.length ? 'check' : 'delete', why: worse.length ? `${worse.join(', ')}.` : 'Ezen a rendszeren nem jobb, csak több helyet foglal.', warnings };
  });
}
