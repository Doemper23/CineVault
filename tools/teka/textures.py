"""Anyagminták a 3D tékához (eljárással készült, saját képek). Futtatás: python textures.py KIMENET"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = sys.argv[1]; r = np.random.default_rng(3)
def noise(n, beta, seed, ax=1.0, ay=1.0):
    """Csempézhető zaj 1/f^beta színképpel; ax/ay: nyújtás."""
    g = np.random.default_rng(seed); fx = np.fft.fftfreq(n)[None] * n * ax; fy = np.fft.fftfreq(n)[:, None] * n * ay
    f = np.sqrt(fx**2 + fy**2); f[0, 0] = 1
    a = np.fft.ifft2(np.fft.fft2(g.standard_normal((n, n))) / f**beta).real
    return (a - a.mean()) / a.std()
def save(name, a, q=86): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6)
def normal(name, h, k):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.dstack([-dx, dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True); n = n * .5 + .5; n = (n[::2, ::2] + n[1::2, ::2] + n[::2, 1::2] + n[1::2, 1::2]) / 4 if len(n) > 512 else n; save(name, n, 74)
srgb = lambda c: np.array(c) / 255

# szőnyeg: 90-es évekbeli konfettis minta, bolyhos szál
N = 1024
im = Image.new('RGB', (N * 2, N * 2), (47, 42, 74)); d = ImageDraw.Draw(im)
cols = [(196, 72, 120), (72, 160, 170), (214, 160, 70), (120, 86, 190), (88, 116, 200)]
for i in range(120):
    x, y, a = r.random() * 2 * N, r.random() * 2 * N, r.random() * 6.28; c = cols[r.integers(5)]; k = r.integers(4); s = 30 + r.random() * 34
    for ox in (-2 * N, 0, 2 * N):
        for oy in (-2 * N, 0, 2 * N):
            X, Y = x + ox, y + oy; ca, sa = np.cos(a), np.sin(a); P = lambda u, v: (X + (u * ca - v * sa) * s, Y + (u * sa + v * ca) * s)
            if k == 0: d.polygon([P(0, -1), P(.85, .6), P(-.85, .6)], outline=c, width=11)
            elif k == 1: d.line([P(t, .4 * np.sin(t * 5)) for t in np.linspace(-1.4, 1.4, 24)], fill=c, width=13, joint='curve')
            elif k == 2: d.ellipse([X - s * .5, Y - s * .5, X + s * .5, Y + s * .5], outline=c, width=11)
            else: d.line([P(-1, 0), P(-.4, .6), P(.2, -.6), P(.9, .3)], fill=c, width=12, joint='curve')
a = np.asarray(im.resize((N, N), Image.LANCZOS)).astype(float) / 255
fib = noise(N, .35, 1); clump = noise(N, 1.1, 2)
j = (np.arange(N) + (r.standard_normal((N, N)) * 2.2).astype(int)) % N; a = a[np.arange(N)[:, None], j]
a *= (1 + .17 * fib + .05 * clump)[..., None] * .92
save('carpet', a, 84); normal('carpet_n', fib + .5 * clump, .55)

# fa: tölgyszínű laminált lap, vízszintes erezet
n = 1024
grain = noise(n, 1.25, 5, ax=16, ay=1); fine = noise(n, .7, 6, ax=30, ay=1); wav = noise(n, 1.9, 8, ax=5, ay=1)
ring = .5 + .5 * np.sin((np.arange(n)[:, None] / n * 9 + wav * .22) * 2 * np.pi)
t = np.clip(.5 + .16 * grain + .12 * fine + .16 * (ring - .5), 0, 1)[..., None]
w = srgb([120, 78, 44]) * (1 - t) + srgb([190, 137, 88]) * t
save('wood', w, 86); normal('wood_n', fine + .4 * grain, .16)

# fal: festett vakolat; mennyezet: ásványgyapot lap 60 cm-es ráccsal (egy minta = 2x2 lap)
h = noise(512, 1.0, 9); save('wall', srgb([206, 196, 178]) * (1 + .018 * h + .02 * noise(512, 1.8, 10))[..., None]); normal('wall_n', noise(512, 1.5, 9), .5)
n = 1024; c = np.ones((n, n)) * .87 + .012 * noise(n, 1.2, 12)
im = Image.fromarray((c * 255).astype(np.uint8)); d = ImageDraw.Draw(im)
for i in range(5200):
    x, y = r.integers(0, n, 2); s = r.random()**3 * 3 + .6; d.ellipse([x, y, x + s * (1 + r.random()), y + s], fill=int(90 + r.random() * 90))
c = np.asarray(im).astype(float) / 255
u = np.arange(n) % (n // 2); e = np.minimum(u, n // 2 - u)
g = np.minimum(e[None], e[:, None]).astype(float)
c = np.where(g < 9, .9, c); c = np.where((g >= 9) & (g < 13), .42, c); c = np.where((g >= 13) & (g < 18), c * .86, c)
save('ceiling', c[..., None] * srgb([238, 234, 226]))
# pult: sötét, finoman szemcsés lap; műanyag: apró szemcse
k = noise(512, .5, 14); save('counter', srgb([66, 60, 84]) * (1 + .09 * k)[..., None])
normal('grain_n', noise(512, .8, 15), .22)

# éjszakai utca az ablakon túl: elmosott épületek, ablakfények, lámpák
wd, hg = 2048, 448
im = Image.new('RGB', (wd, hg), (9, 12, 26)); d = ImageDraw.Draw(im)
x = 0
while x < wd:
    bw = int(120 + r.random() * 210); top = int(20 + r.random() * 120); b = int(13 + r.random() * 12); d.rectangle([x, top, x + bw, 380], fill=(b, b + 2, b + 12))
    for wx in range(x + 14, x + bw - 20, 34):
        for wy in range(top + 18, 300, 44):
            if r.random() < .3: v = r.random() * .8 + .25; d.rectangle([wx, wy, wx + 15, wy + 23], fill=(int(235 * v), int(170 * v), int(88 * v)))
    if r.random() < .75:
        cc = [(230, 60, 90), (60, 170, 240), (240, 160, 50), (90, 220, 150)][r.integers(4)]; d.rectangle([x + 12, 306, x + bw - 12, 326], fill=cc); d.rectangle([x + 18, 332, x + bw - 18, 378], fill=tuple(int(v * .33) + 20 for v in cc))
    x += bw
d.rectangle([0, 380, wd, hg], fill=(17, 18, 27))
for i in range(9):
    lx = int(r.random() * wd); d.line([lx, 90, lx, 380], fill=(20, 20, 28), width=5); d.ellipse([lx - 15, 78, lx + 15, 108], fill=(255, 205, 130)); d.ellipse([lx - 70, 384, lx + 70, 420], fill=(92, 72, 46))
for i in range(7):
    lx = int(r.random() * wd); q = (255, 236, 205) if r.random() < .5 else (225, 34, 30); d.ellipse([lx, 356, lx + 14, 370], fill=q); d.ellipse([lx + 58, 356, lx + 72, 370], fill=q)
im = im.filter(ImageFilter.GaussianBlur(7)); a = np.asarray(im).astype(float) / 255
save('night', a, 84)
