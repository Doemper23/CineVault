import test from 'node:test';
import assert from 'node:assert/strict';
import { adviseDuplicates } from './setupFit.js';

const src = (o = {}) => ({
  path: `/m/${o.name}/${o.name}.mkv`, minutes: 120, container: 'MKV', replaceReasons: [], subtitleLanguages: [],
  audio: (o.langs || ['angol']).map((language) => ({ language })),
  video: { range: o.range || 'HDR10', codec: 'HEVC (H.265)' },
  raw: { resKey: o.res || '4K', hdr: (o.range || 'HDR10') !== 'SDR', codecKey: 'hevc', videoBps: (o.mbps || 20) * 1e6, sizeBytes: (o.gb || 20) * 1e9, maxChannels: o.ch || 6 },
  ...o.extra,
});
const verdicts = (...list) => adviseDuplicates(list).map((a) => a.verdict);

test('HDR10-alapú kép nyer a csak Dolby Vision és az SDR fölött', () => {
  assert.deepEqual(verdicts(src({ name: 'dv', range: 'Dolby Vision' }), src({ name: 'sdr', range: 'SDR' }), src({ name: 'dvhdr', range: 'Dolby Vision + HDR10' })), ['delete', 'delete', 'keep']);
});

test('azonos minőségnél a kisebb marad; a felbontás és az 5.1 számít', () => {
  assert.deepEqual(verdicts(src({ name: 'a', gb: 30 }), src({ name: 'b', gb: 20 })), ['delete', 'keep']);
  assert.deepEqual(verdicts(src({ name: 'fhd', res: '1080p', range: 'SDR', mbps: 30 }), src({ name: 'uhd', mbps: 15 })), ['delete', 'keep']);
  const [stereo] = adviseDuplicates([src({ name: 's', ch: 2 }), src({ name: 'six' })]);
  assert.match(stereo.why, /5\.1/);
});

test('olvashatatlan fájl: nem marad meg, de vakon törölni sem javasolja', () => {
  const broken = { path: '/m/x.mkv', video: null, audio: [], subtitleLanguages: [], replaceReasons: ['a Jellyfin nem tudta elemezni'], raw: {} };
  assert.deepEqual(verdicts(broken, src({ name: 'ok' })), ['check', 'keep']);
  assert.deepEqual(verdicts(broken, broken), ['check', 'check']);
  assert.deepEqual(verdicts({ missing: true }, src({ name: 'ok' })), ['check', 'keep']);
});

test('veszteséggel járó törlésnél figyelmeztet', () => {
  const keep = src({ name: 'keep' });
  const weak = { res: '1080p', range: 'SDR' };
  assert.deepEqual(verdicts(keep, src({ name: 'hu', ...weak, langs: ['magyar'] })), ['keep', 'check']);
  assert.deepEqual(verdicts(keep, src({ name: 'cut', ...weak, extra: { minutes: 150 } })), ['keep', 'check']);
  assert.deepEqual(verdicts(keep, { ...src({ name: 'same', ...weak }), path: keep.path }), ['keep', 'check']);
  assert.deepEqual(verdicts(src({ name: 'sample', extra: { minutes: 2 } }), src({ name: 'full', ...weak })), ['check', 'keep']); // a minta nem maradhat
});
