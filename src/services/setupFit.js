// „Mennyire ideális a fájl a setupomhoz?” – a felhasználó lánca:
// Samsung QE65Q7F (4K, HDR10/HDR10+/HLG, nincs Dolby Vision, nincs DTS-átengedés)
// ← Apple TV 4K + Infuse → TV → HDMI ARC → Sony HT-S40R (5.1, csak Dolby Digital és 2 csatornás LPCM).
// Következmény: a hang a hangprojektorra mindenképp legfeljebb Dolby Digital 5.1-ként jut el,
// ezért a hangnál csak a csatornaszám számít; a képnél a 4K + HDR10/HDR10+ az ideális.

export const SETUP_NAME = 'Samsung Q7F + Apple TV 4K + Sony HT-S40R';

const HDR_OK = new Set(['HDR10', 'HDR10+', 'HLG', 'Dolby Vision + HDR10', 'Dolby Vision + HDR10+', 'Dolby Vision + HLG', 'HDR']);

// tier: 'ideal' | 'ok' | 'poor'; issues: rövid okok (rontanak), notes: tájékoztatás (nem rontanak).
export function setupFit(src) {
  if (!src?.raw || !src.video) return { tier: 'poor', issues: ['nincs videósáv'], notes: [] };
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
