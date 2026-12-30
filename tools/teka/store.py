"""A 3D videotéka modellje, megvilágítása és textúrái (Blender Cycles).

Futtatás (bpy a PyPI-ról, Python 3.13):  python store.py KIMENET [lightmap-méret] [minták] [--preview]
Kimenet: store.bin + store.json (geometria, polcsorok), light.webp (fénytérkép), env.hdr (tükröződés), *.webp (anyagminták).
Koordináták: three.js szerint (méter, Y felfelé); a Blenderbe (x, -z, y) kerül.
"""
import json, math, struct, sys, os
import numpy as np
from PIL import Image, ImageFilter
import bpy, bmesh

OUT = sys.argv[1]
SIZE = int(sys.argv[2]) if len(sys.argv) > 2 else 1024
SPP = int(sys.argv[3]) if len(sys.argv) > 3 else 32
PREVIEW = '--preview' in sys.argv
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)

W, D, H = 14.0, 11.0, 3.0            # a terem
X0, X1, Z0, Z1 = -W / 2, W / 2, -D / 2, D / 2
PITCH, SLOTS = 0.125, 8              # egy polcelem 1 m, 8 kazetta
TAPE_W, TAPE_H, TAPE_D = 0.116, 0.2, 0.029
TILT = math.radians(9)

# anyag: alapszín a pattanó fényhez (lineáris), sugárzás
MAT = {
    'carpet': ((0.1, 0.085, 0.13), 0), 'wall': ((0.62, 0.55, 0.45), 0), 'band': ((0.13, 0.05, 0.36), 0),
    'ceiling': ((0.72, 0.71, 0.68), 0), 'wood': ((0.36, 0.2, 0.1), 0), 'black': ((0.025, 0.025, 0.028), 0),
    'counter': ((0.06, 0.05, 0.09), 0), 'metal': ((0.35, 0.35, 0.36), 0), 'beige': ((0.5, 0.46, 0.38), 0),
    'lamp': ((1.0, 0.82, 0.6), 13.0), 'lampoff': ((0.42, 0.41, 0.39), 0), 'header': ((0.42, 0.3, 1.0), 0.3), 'neon': ((0.6, 0.22, 1.0), 16.0),
    'neonblue': ((0.12, 0.42, 1.0), 14.0), 'screen': ((0.16, 0.3, 1.0), 3.0), 'bulb': ((1.0, 0.6, 0.28), 30.0),
    'night': ((0.05, 0.07, 0.16), 0.5), 'tape': ((0.2, 0.17, 0.16), 0), 'poster': ((0.22, 0.18, 0.17), 0), 'bulbglass': ((0.55, 0.12, 0.1), 0), 'exit': ((0.1, 1.0, 0.35), 2.5),
}
UVM = {'carpet': 2.4, 'wall': 2.0, 'band': 2.0, 'ceiling': 1.2, 'wood': 1.0, 'black': 1.0, 'counter': 1.0}  # hány métert fed a minta

quads = []   # (4 sarok, anyag, uv0) – a sarkok kívülről nézve az óramutatóval ellentétesen
def quad(mat, o, u, v, uv=None, scale=1.0):
    o, u, v = map(lambda a: np.array(a, float), (o, u, v))
    lu, lv = np.linalg.norm(u), np.linalg.norm(v)
    if uv is None:
        m = UVM.get(mat, 1.0)
        n = np.cross(u, v)
        off = (rng.random(2) if mat == 'wood' else np.array([0, 0]))
        if mat in ('carpet', 'ceiling'):
            f = lambda p: (p[0] / m, -p[2] / m)
        else:
            f = None
        if f: uv = [f(o), f(o + u), f(o + u + v), f(o + v)]
        else:
            a, b = lu / m, lv / m
            if mat == 'wood' and lv > lu:  # az erezet a hosszabb oldallal fut
                uv = [(off[0], off[1]), (off[0], off[1] + a), (off[0] + b, off[1] + a), (off[0] + b, off[1])]
            else:
                uv = [(off[0], off[1]), (off[0] + a, off[1]), (off[0] + a, off[1] + b), (off[0], off[1] + b)]
    quads.append(dict(mat=mat, p=[o, o + u, o + u + v, o + v], uv=uv, lu=lu, lv=lv, scale=scale))
    return len(quads) - 1

def box(mat, a, b, faces='xXyYzZ', frame=None, scale=1.0):
    """Tengelyekkel párhuzamos doboz a..b sarkokkal; faces: melyik lapok kellenek. frame: (origó, jobbra, előre) forgatás."""
    (ax, ay, az), (bx, by, bz) = a, b
    dx, dy, dz = bx - ax, by - ay, bz - az
    f = {'Z': ((ax, ay, bz), (dx, 0, 0), (0, dy, 0)), 'z': ((bx, ay, az), (-dx, 0, 0), (0, dy, 0)),
         'X': ((bx, ay, bz), (0, 0, -dz), (0, dy, 0)), 'x': ((ax, ay, az), (0, 0, dz), (0, dy, 0)),
         'Y': ((ax, by, bz), (dx, 0, 0), (0, 0, -dz)), 'y': ((ax, ay, az), (dx, 0, 0), (0, 0, dz))}
    ids = {}
    for k in faces:
        o, u, v = (np.array(t, float) for t in f[k])
        if frame:
            O, R, F = (np.array(t, float) for t in frame)
            rot = lambda t: R * t[0] + np.array([0, 1, 0]) * t[1] + F * t[2]
            o, u, v = O + rot(o), rot(u), rot(v)
        ids[k] = quad(mat, o, u, v, scale=scale)
    return ids

rows, units, colliders, posters = [], [], [], []

def unit(O, R, F, tiers, depth, wall):
    """Egy 1 m-es polcelem. O: a hátlap bal alsó sarka (szemből nézve), R: jobbra, F: a néző felé."""
    fr = (O, R, F)
    base = 0.2
    T = 0.285
    top = base + tiers * T
    box('black', (0, 0, 0), (1, 0.16, depth - 0.05), 'Z', fr)
    box('wood', (0.0, 0.02, 0), (1, top, 0.012), 'Z', fr)
    for i in range(tiers + 1):
        y = base + i * T
        box('wood', (0.012, y - 0.022, 0.012), (0.988, y, depth if i < tiers else depth - 0.02), 'ZYy' if i < tiers or not wall else 'ZYy', fr)
        if i < tiers:
            box('black', (0.012, y, depth - 0.006), (0.988, y + 0.012, depth), 'Zz Y'.replace(' ', ''), fr)  # peremléc
            # a kazetták elülső síkja: ebből kapják a fényt a kazetták
            s, c = math.sin(TILT), math.cos(TILT)
            z0 = depth - 0.012
            O3, R3, F3 = (np.array(t, float) for t in fr)
            up = np.array([0, 1, 0]) * c - F3 * s
            nrm = F3 * c + np.array([0, 1, 0]) * s
            o = O3 + R3 * 0.0 + np.array([0, 1, 0]) * (y + 0.002) + F3 * z0
            q = quad('tape', o + R3 * 0.014, R3 * 0.972, up * TAPE_H)
            tq = quad('tape', o + R3 * 0.014 + up * TAPE_H, R3 * 0.972, -nrm * TAPE_D)
            rows.append(dict(unit=len(units), o=(o + R3 * 0.0).tolist(), r=R3.tolist(), n=nrm.tolist(), q=q))
    hh = 0.22
    hy = top + 0.02
    hz = depth - 0.03 if wall else 0.05
    h = box('header', (0.01, hy + 0.012, hz - 0.03), (0.99, hy + hh - 0.012, hz), 'Z', fr)
    box('black', (0, hy, 0), (1, hy + 0.012, hz + 0.004), 'ZYy' if wall else 'ZY', fr)
    box('black', (0, hy + hh - 0.012, 0), (1, hy + hh, hz + 0.004), 'ZYy' if wall else 'ZY', fr)
    units.append(dict(cap=tiers * SLOTS, wall=wall, header=h['Z']))

def upright(O, R, F, height, depth, ends=''):
    box('wood', (-0.012, 0, 0), (0.012, height, depth + 0.004), 'xXZY', (O, R, F))

def run(O, R, F, n, tiers, depth, wall):
    O, R, F = (np.array(t, float) for t in (O, R, F))
    for i in range(n): unit(O + R * i, R, F, tiers, depth, wall)
    top = 0.2 + tiers * 0.285 + (0.24 if wall else 0)
    for i in range(n + 1): upright(O + R * i, R, F, top, depth)

WD, GD = 0.32, 0.31
# bal fal (az ajtótól befelé), hátsó fal, jobb fal
run((X0, 0, 4.0), (0, 0, -1), (1, 0, 0), 9, 6, WD, True)
run((-6.5, 0, Z0), (1, 0, 0), (0, 0, 1), 13, 6, WD, True)
run((X1, 0, -5.0), (0, 0, 1), (-1, 0, 0), 6, 6, WD, True)
colliders += [[X0, X0 + WD, -5.0, 4.0], [-6.5, 6.5, Z0, Z0 + WD], [X1 - WD, X1, -5.0, 1.0]]
GX = [-4.4, -2.2, 0.0, 2.2, 4.4]
GZ0, GZ1 = -3.4, 1.6
for gx in GX:
    run((gx, 0, GZ1), (0, 0, -1), (1, 0, 0), 5, 4, GD, False)
    run((gx, 0, GZ0), (0, 0, 1), (-1, 0, 0), 5, 4, GD, False)
    # végoldalak: fa lap, rajta plakáttartó
    for z, s in ((GZ1, 1), (GZ0, -1)):
        a, b = (z, z + 0.03) if s > 0 else (z - 0.03, z)
        box('wood', (gx - GD - 0.01, 0, a), (gx + GD + 0.01, 1.62, b), 'xXzZY')
        zf = z + s * 0.031
        px, py, pw, ph = gx, 0.92, 0.5, 0.75
        box('black', (px - pw / 2 - 0.02, py - ph / 2 - 0.02, min(zf, zf + s * 0.012)), (px + pw / 2 + 0.02, py + ph / 2 + 0.02, max(zf, zf + s * 0.012)), 'xXyYzZ')
        o = (px - s * pw / 2, py - ph / 2, zf + s * 0.013)
        posters.append(quad('poster', o, (s * pw, 0, 0), (0, ph, 0), uv=[(0, 0), (1, 0), (1, 1), (0, 1)]))
    colliders.append([gx - GD - 0.01, gx + GD + 0.01, GZ0 - 0.04, GZ1 + 0.04])

# --- terem ---
quad('carpet', (X0, 0, Z1), (W, 0, 0), (0, 0, -D))
quad('ceiling', (X0, H, Z0), (W, 0, 0), (0, 0, D))
BY0, BY1 = 2.36, 2.44
def wall_strip(o, u, holes=()):
    """Falszakasz sávval; u a fal iránya szemből nézve balról jobbra."""
    o, u = np.array(o, float), np.array(u, float)
    L = np.linalg.norm(u); d = u / L
    def part(a, b, y0, y1):
        for m, ya, yb in (('wall', 0, BY0), ('band', BY0, BY1), ('wall', BY1, H)):
            p, q = max(y0, ya), min(y1, yb)
            if q > p + 1e-6 and b > a + 1e-6: quad(m, o + d * a + np.array([0, p, 0]), d * (b - a), (0, q - p, 0))
    x = 0
    for a, b, y0, y1 in holes:
        part(x, a, 0, H); part(a, b, 0, y0); part(a, b, y1, H); x = b
    part(x, L, 0, H)
wall_strip((X0, 0, Z1), (0, 0, -D))
wall_strip((X0, 0, Z0), (W, 0, 0))
wall_strip((X1, 0, Z0), (0, 0, D))
DOOR = (-1.0, 1.0)
holes = [(W / 2 - 6.4, W / 2 - 1.5, 0.75, 2.3), (W / 2 - 1.0, W / 2 + 1.0, 0.0, 2.3), (W / 2 + 1.5, W / 2 + 6.4, 0.75, 2.3)]
wall_strip((X1, 0, Z1), (-W, 0, 0), holes)
# szegőléc
for a, b, f in (((X0, 0, 4.0), (X0 + 0.015, 0.09, Z1), 'XY'), ((X1 - 0.015, 0, 1.0), (X1, 0.09, Z1), 'xY'), ((X0, 0, Z1 - 0.015), (-1.06, 0.09, Z1), 'zY'), ((1.06, 0, Z1 - 0.015), (X1, 0.09, Z1), 'zY')):
    box('black', a, b, f)
# ablakok, ajtó: keret, éjszakai utca
for x0, x1, y0 in ((-6.4, -1.5, 0.75), (1.5, 6.4, 0.75), (-1.0, 1.0, 0.0)):
    n = 3 if y0 else 2
    t = 0.05
    box('black', (x0, y0, Z1 - 0.03), (x0 + t, 2.3, Z1 + 0.1), 'xXz'); box('black', (x1 - t, y0, Z1 - 0.03), (x1, 2.3, Z1 + 0.1), 'xXz')
    box('black', (x0, 2.3 - t, Z1 - 0.03), (x1, 2.3, Z1 + 0.1), 'yz')
    box('black', (x0, y0, Z1 - 0.03), (x1, y0 + (t if y0 else 0.18), Z1 + 0.1), 'Yz')
    for i in range(1, n): 
        m = x0 + (x1 - x0) * i / n
        box('black', (m - 0.03, y0, Z1 - 0.03), (m + 0.03, 2.3, Z1 + 0.1), 'xXz')
    if y0: box('wood', (x0 - 0.05, y0 - 0.04, Z1 - 0.22), (x1 + 0.05, y0, Z1), 'xXyYz')
for s in (-1, 1): box('metal', (s * 0.12 - 0.014, 0.85, Z1 - 0.085), (s * 0.12 + 0.014, 1.45, Z1 - 0.06), 'xXyYzZ')
quad('night', (9.5, -0.4, Z1 + 2.2), (-19, 0, 0), (0, 4.2, 0), uv=[(0, 0), (1, 0), (1, 1), (0, 1)], scale=0.1)
quad('exit', (0.3, 2.42, Z1 - 0.03), (-0.6, 0, 0), (0, 0.2, 0), uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
box('black', (-0.32, 2.4, Z1 - 0.029), (0.32, 2.64, Z1), 'xXyY')
LAMP_OFF = {(-3, -5), (1, -2), (-6, 0), (3, 0), (-1, 3), (6, -5), (3, 4), (6, 3), (-3, 3)}   # hangulat: nem ég mind
# mennyezeti lámpák a 60 cm-es kazettás ráccsal
for gx in (-5.8, -3.4, -1.0, 1.0, 3.4, 5.8):
    for gz in (-4.6, -2.2, 0.2, 2.6, 4.4):
        cx = X0 + 0.6 * round((gx - X0) / 0.6); cz = Z0 + 0.6 * round((gz - Z0) / 0.6)
        off = (round(gx), round(gz)) in LAMP_OFF
        quad('lampoff' if off else 'lamp', (cx - 0.28, H - 0.012, cz - 0.58), (0.56, 0, 0), (0, 0, 1.16), scale=0.3)
        for a, b in (((cx - 0.3, H - 0.02, cz - 0.6), (cx + 0.3, H, cz - 0.58)), ((cx - 0.3, H - 0.02, cz + 0.58), (cx + 0.3, H, cz + 0.6)), ((cx - 0.3, H - 0.02, cz - 0.6), (cx - 0.28, H, cz + 0.6)), ((cx + 0.28, H - 0.02, cz - 0.6), (cx + 0.3, H, cz + 0.6)), ((cx - 0.012, H - 0.025, cz - 0.6), (cx + 0.012, H - 0.005, cz + 0.6))):
            box('metal', a, b, 'xXyzZ', scale=0.5)
# keretezett plakátok a polcok fölött
def framed(c, r, f, w=0.44, h=0.62):
    c, r, f = (np.array(t, float) for t in (c, r, f))
    up = np.array([0, 1, 0])
    fr = (c - r * w / 2 - up * h / 2, r, f)
    box('black', (-0.02, -0.02, 0), (w + 0.02, h + 0.02, 0.02), 'xXyYZ', fr)
    posters.append(quad('poster', c - r * w / 2 - up * h / 2 + f * 0.021, r * w, up * h, uv=[(0, 0), (1, 0), (1, 1), (0, 1)]))
for x in np.arange(-5.4, 5.5, 1.35): framed((x, 2.72, Z0), (1, 0, 0), (0, 0, 1), 0.34, 0.5)
for z in (3.0, 1.65, 0.3, -1.05, -2.4, -3.75): framed((X0, 2.72, z), (0, 0, -1), (1, 0, 0), 0.34, 0.5)
for z in (-3.75, -2.4, -1.05, 0.3): framed((X1, 2.72, z), (0, 0, 1), (-1, 0, 0), 0.34, 0.5)
framed((X0, 1.45, 4.75), (0, 0, -1), (1, 0, 0), 0.68, 1.0)
# pult: L alak a jobb első sarokban
C0, C1, CH = 3.3, 2.55, 1.02
box('counter', (C0, 0, C1), (C0 + 0.55, CH, 4.85), 'xXzZ'); box('counter', (C0 + 0.55, 0, C1), (X1, CH, C1 + 0.55), 'zZ')
box('wood', (C0 - 0.05, CH, C1 - 0.05), (C0 + 0.6, CH + 0.04, 4.9), 'xXyYzZ'); box('wood', (C0 + 0.6, CH, C1 - 0.05), (X1, CH + 0.04, C1 + 0.6), 'xXyYzZ')
box('black', (C0 - 0.004, 0, C1 - 0.004), (C0 + 0.55, 0.1, 4.855), 'xzZ'); box('black', (C0 + 0.55, 0, C1 - 0.004), (X1, 0.1, C1 + 0.5), 'z')
box('band', (C0 - 0.006, 0.52, C1 - 0.006), (C0 + 0.5, 0.6, 4.856), 'xzZ'); box('band', (C0 + 0.5, 0.52, C1 - 0.006), (X1, 0.6, C1 + 0.5), 'z')
colliders += [[C0 - 0.05, C0 + 0.6, C1 - 0.05, Z1], [C0 - 0.05, X1, C1 - 0.05, C1 + 0.6]]
# polc a pult mögött
box('wood', (X1 - 0.24, 1.32, 3.1), (X1, 1.35, 5.2), 'xyYzZ'); box('wood', (X1 - 0.24, 1.7, 3.1), (X1, 1.73, 5.2), 'xyYzZ')
z = 3.16
while z < 5.1:
    for y in (1.35, 1.73):
        if rng.random() < 0.86:
            h = TAPE_H * (1 if rng.random() < .8 else .93)
            box('black', (X1 - 0.19, y, z), (X1 - 0.03 + 0.0, y + h, z + 0.027), 'xYzZ', scale=0.6)
    z += 0.031

# --- tárgyak: lekerekített dobozok, hengerek ---
props = []   # (bmesh-építő, anyag)
def rbox(mat, a, b, r=0.012, rot=0, seg=3):
    a, b = np.array(a, float), np.array(b, float); props.append(('box', mat, (a + b) / 2, b - a, r, rot, seg))
def cyl(mat, c, r1, r2, h, seg=28, axis='y'): props.append(('cyl', mat, np.array(c, float), r1, r2, h, seg, axis))
def tube(mat, pts, r, closed=False): props.append(('tube', mat, pts, r, closed))
def crt(cx, cy, cz, rot, s=1.0, body='beige'):
    """Képcsöves tévé; rot: fokban, 0 = +z felé néz."""
    R = math.radians(rot); r = np.array([math.cos(R), 0, -math.sin(R)]); f = np.array([math.sin(R), 0, math.cos(R)])
    at = lambda x, y, z: np.array([cx, cy, cz]) + (r * x + f * z + np.array([0, 1, 0]) * y) * s
    def rb(mat, x, y, z, w, h, d, rad): props.append(('box', mat, at(x, y, z), np.array([w, h, d]) * s, rad * s, rot, 3))
    rb(body, 0, 0.21, 0.0, 0.5, 0.42, 0.12, 0.018); rb(body, 0, 0.2, -0.16, 0.4, 0.33, 0.24, 0.05); rb('black', -0.03, 0.235, 0.056, 0.39, 0.31, 0.02, 0.012)
    for i in range(3): rb('black', 0.21, 0.32 - i * 0.05, 0.06, 0.022, 0.022, 0.012, 0.003)
    quad('screen', at(-0.03 - 0.17, 0.235 - 0.13, 0.0685), r * 0.34 * s, np.array([0, 0.26, 0]) * s, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
crt(C0 + 0.3, CH + 0.04, 3.05, -62, 0.8)
crt(6.55, 2.2, 5.05, -140, 1.0, 'black'); box('black', (6.5, 2.62, 5.0), (6.56, H, 5.06), 'xXzZ'); rbox('black', (6.25, 2.17, 4.75), (6.85, 2.2, 5.35), 0.006)
# pénztárgép, visszatekercselő, csengő, papírok, lámpa, kazettakupac
rbox('beige', (4.55, CH + 0.04, C1 + 0.06), (4.95, CH + 0.17, C1 + 0.5), 0.02); rbox('beige', (4.6, CH + 0.17, C1 + 0.04), (4.9, CH + 0.3, C1 + 0.22), 0.025)
rbox('black', (4.64, CH + 0.2, C1 + 0.025), (4.86, CH + 0.28, C1 + 0.05), 0.006)
rbox('black', (5.5, CH + 0.04, C1 + 0.1), (5.72, CH + 0.12, C1 + 0.4), 0.02)
cyl('metal', (C0 + 0.16, CH + 0.055, 3.75), 0.042, 0.02, 0.035); cyl('black', (C0 + 0.16, CH + 0.044, 3.75), 0.05, 0.05, 0.008)
cyl('black', (C0 + 0.3, CH + 0.05, 4.55), 0.07, 0.065, 0.02); cyl('metal', (C0 + 0.3, CH + 0.2, 4.55), 0.007, 0.007, 0.3, 12); cyl('band', (C0 + 0.3, CH + 0.4, 4.55), 0.13, 0.075, 0.15); cyl('bulb', (C0 + 0.3, CH + 0.37, 4.55), 0.03, 0.03, 0.05, 14)
for i in range(6): rbox('black', (C0 + 0.18 + rng.random() * .02, CH + 0.041 + i * 0.03, 4.0 + rng.random() * .02), (C0 + 0.38, CH + 0.069 + i * 0.03, 4.116), 0.003, rot=float(rng.normal(0, 5)), seg=1)
# visszahozó láda az ajtónál, bárszék, szemetes
rbox('counter', (1.55, 0, 4.95), (2.15, 0.7, 5.4), 0.02); rbox('black', (1.65, 0.52, 4.94), (2.05, 0.58, 4.96), 0.004)
colliders.append([1.5, 2.2, 4.9, Z1])
cyl('black', (5.2, 0.66, 3.9), 0.18, 0.18, 0.06); cyl('metal', (5.2, 0.33, 3.9), 0.025, 0.025, 0.64, 16); cyl('metal', (5.2, 0.015, 3.9), 0.2, 0.2, 0.025)
cyl('black', (-6.65, 0.22, 5.15), 0.13, 0.16, 0.44)
colliders.append([-6.9, -6.4, 4.95, Z1])
cyl('metal', (-1.55, 0.03, 4.95), 0.17, 0.17, 0.06); cyl('metal', (-1.55, 0.45, 4.95), 0.03, 0.03, 0.8, 16); rbox('band', (-1.67, 0.84, 4.83), (-1.43, 1.06, 5.07), 0.02); cyl('bulbglass', (-1.55, 1.2, 4.95), 0.13, 0.15, 0.27); cyl('band', (-1.55, 1.36, 4.95), 0.155, 0.08, 0.06)
colliders.append([-1.75, -1.35, 4.75, Z1])
# álló térelválasztó oszlop nincs; neonfelirat: „DÖMETÉKA” + jegy a pult mögötti falon
import urllib.request
def neon_text(text, origin, r, height, mat, tube_r):
    font_paths = [p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',) if os.path.exists(p)]
    L = {  # egyvonalas betűk 0..1 magasságban
        'D': [[(0, 0), (0, 1), (.28, 1), (.52, .84), (.6, .5), (.52, .16), (.28, 0), (0, 0)]],
        'Ö': [[(.32, 0), (.1, .14), (0, .5), (.1, .86), (.32, 1), (.54, .86), (.64, .5), (.54, .14), (.32, 0)], [(.2, 1.17), (.2, 1.24)], [(.44, 1.17), (.44, 1.24)]],
        'M': [[(0, 0), (.04, 1), (.36, .36), (.68, 1), (.72, 0)]], 'E': [[(.5, 1), (0, 1), (0, 0), (.5, 0)], [(0, .52), (.42, .52)]],
        'É': [[(.5, 1), (0, 1), (0, 0), (.5, 0)], [(0, .52), (.42, .52)], [(.2, 1.12), (.36, 1.28)]], 'T': [[(0, 1), (.6, 1)], [(.3, 1), (.3, 0)]],
        'K': [[(0, 0), (0, 1)], [(.54, 1), (0, .46)], [(.16, .6), (.56, 0)]], 'A': [[(0, 0), (.32, 1), (.64, 0)], [(.12, .36), (.52, .36)]],
    }
    x = 0; o = np.array(origin, float); r = np.array(r, float)
    for ch in text:
        w = max(p[0] for s in L[ch] for p in s)
        for s in L[ch]: tube(mat, [o + r * (x + p[0]) * height + np.array([0, p[1] * height, 0]) for p in s], tube_r)
        x += w + 0.22
    return x * height
wt = 5.13 * 0.3
neon_text('DÖMETÉKA', (X1 - 0.05, 2.0, 3.25), (0, 0, 1), 0.3, 'neon', 0.0085)
tube('neonblue', [np.array([X1 - 0.045, y, z]) for y, z in ((1.9, 3.12), (1.9, 5.2))], 0.006)

# --- fénytérkép-elrendezés: minden lap saját téglalapot kap ---
PAD = 2
def lay(dens):
    items = []
    for i, q in enumerate(quads):
        s = dens * q['scale']
        w, h = max(3, round(q['lu'] * s)), max(3, round(q['lv'] * s))
        rot = h > w
        items.append([(h, w) if rot else (w, h), rot, i])
    big = round(SIZE * PROP)
    items.append([(big, big), False, -1])
    items.sort(key=lambda t: -t[0][1])
    x = y = rowh = 0; out = {}
    for (w, h), rot, i in items:
        if w + 2 * PAD > SIZE: return None
        if x + w + 2 * PAD > SIZE: x = 0; y += rowh; rowh = 0
        if y + h + 2 * PAD > SIZE: return None
        out[i] = (x + PAD, y + PAD, w, h, rot); x += w + 2 * PAD; rowh = max(rowh, h + 2 * PAD)
    return out
PROP = 0.16
lo, hi = 1.0, 400.0
for _ in range(24):
    mid = (lo + hi) / 2
    if lay(mid): lo = mid
    else: hi = mid
L = lay(lo)
print('texel/m', round(lo, 1), 'lapok', len(quads), 'polcelem', len(units), 'férőhely', sum(u['cap'] for u in units))
def lm_uv(i):
    x, y, w, h, rot = L[i]
    a, b, c, d = x + .5, y + .5, x + w - .5, y + h - .5
    uv = [(a, b), (c, b), (c, d), (a, d)] if not rot else [(a, d), (a, b), (c, b), (c, d)]
    return [(u / SIZE, v / SIZE) for u, v in uv]

# --- Blender-jelenet ---
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
B = lambda p: (p[0], -p[2], p[1])
mats = {}
names = list(MAT)
for n in names:
    c, e = MAT[n]
    m = bpy.data.materials.new(n); m.use_nodes = True
    nt = m.node_tree; bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (*c, 1) if not e else (*(v * .3 for v in c), 1)
    bs.inputs['Roughness'].default_value = 0.6 if n not in ('carpet', 'wall', 'ceiling') else 0.95
    if e: bs.inputs['Emission Color'].default_value = (*c, 1); bs.inputs['Emission Strength'].default_value = e
    mats[n] = m
me = bpy.data.meshes.new('store')
verts = [B(p) for q in quads for p in q['p']]
me.from_pydata(verts, [], [tuple(range(i * 4, i * 4 + 4)) for i in range(len(quads))])
for n in names: me.materials.append(mats[n])
me.polygons.foreach_set('material_index', [names.index(q['mat']) for q in quads])
u0 = me.uv_layers.new(name='uv0'); u1 = me.uv_layers.new(name='lm')
u0.data.foreach_set('uv', [c for q in quads for uv in q['uv'] for c in uv])
u1.data.foreach_set('uv', [c for i in range(len(quads)) for uv in lm_uv(i) for c in uv])
store = bpy.data.objects.new('store', me); sc.collection.objects.link(store)

bmall = bmesh.new()
def add_prop(p):
    bm = bmesh.new()
    kind, mat = p[0], p[1]
    if kind == 'box':
        _, _, c, s, r, rot, seg = p
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts: v.co = (v.co.x * s[0], v.co.y * s[2], v.co.z * s[1])
        r = min(r, min(s) * .45)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=seg, affect='EDGES', profile=.5)
        a = math.radians(rot)
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=__import__('mathutils').Matrix.Rotation(a, 3, 'Z'))
        bmesh.ops.translate(bm, verts=bm.verts, vec=B(c))
    elif kind == 'cyl':
        _, _, c, r1, r2, h, seg, ax = p
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h)
        bmesh.ops.translate(bm, verts=bm.verts, vec=B(c))
    else:
        _, _, pts, r, closed = p
        from mathutils import Vector
        pts = [Vector(B(q)) for q in pts]
        for a, b in zip(pts, pts[1:]):
            d = b - a; q = Vector((0, 0, 1)).rotation_difference(d.normalized())
            t = bmesh.new(); bmesh.ops.create_cone(t, cap_ends=False, segments=8, radius1=r, radius2=r, depth=d.length)
            bmesh.ops.rotate(t, verts=t.verts, matrix=q.to_matrix()); bmesh.ops.translate(t, verts=t.verts, vec=(a + b) / 2)
            tm = bpy.data.meshes.new('t'); t.to_mesh(tm); bm.from_mesh(tm); t.free()
        for a in pts:
            t = bmesh.new(); bmesh.ops.create_icosphere(t, subdivisions=1, radius=r); bmesh.ops.translate(t, verts=t.verts, vec=a)
            tm = bpy.data.meshes.new('t'); t.to_mesh(tm); bm.from_mesh(tm); t.free()
    for f in bm.faces: f.material_index = names.index(mat); f.smooth = kind != 'box' or f.calc_area() < 1e-3
    tm = bpy.data.meshes.new('p'); bm.to_mesh(tm); bm.free(); bmall.from_mesh(tm)
    n = len(bmall.faces); bmall.faces.ensure_lookup_table()
    for f in list(bmall.faces)[n - len(tm.polygons):]:
        f.material_index = names.index(mat)
for p in props: add_prop(p)
bmesh.ops.recalc_face_normals(bmall, faces=bmall.faces)
pm = bpy.data.meshes.new('props'); bmall.to_mesh(pm)
for n in names: pm.materials.append(mats[n])
pm.uv_layers.new(name='uv0'); pm.uv_layers.new(name='lm')
pobj = bpy.data.objects.new('props', pm); sc.collection.objects.link(pobj)
bpy.context.view_layer.objects.active = pobj; pobj.select_set(True)
pm.uv_layers.active_index = 1
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')
x, y, w, h, _ = L[-1]
lm = pm.uv_layers['lm'].data; a = np.zeros(len(lm) * 2); lm.foreach_get('uv', a)
a = a.reshape(-1, 2) * [w / SIZE, h / SIZE] + [x / SIZE, y / SIZE]; lm.foreach_set('uv', a.ravel())

# --- geometria kiírása anyagonként ---
def export():
    parts, blob = {}, b''
    for ob in (store, pobj):
        m = ob.data; m.calc_loop_triangles()
        uv0 = m.uv_layers['uv0'].data; uvl = m.uv_layers['lm'].data
        cn = m.corner_normals
        for t in m.loop_triangles:
            n = names[t.material_index]
            if n in ('tape', 'header', 'poster'): continue   # ezeket a böngésző rajzolja
            P = parts.setdefault(n, [])
            for li, vi in zip(t.loops, t.vertices):
                co = m.vertices[vi].co; no = cn[li].vector
                P.append((co.x, co.z, -co.y, no.x, no.z, -no.y, *uv0[li].uv, *uvl[li].uv))
    meta = {}
    for n, P in parts.items():
        arr = np.array(P, np.float32); uq, inv = np.unique(np.round(arr, 5), axis=0, return_inverse=True)
        inv = inv.ravel().astype(np.uint32)
        meta[n] = dict(v=[len(blob), len(uq)], i=[len(blob) + uq.nbytes, len(inv)]); blob += uq.astype(np.float32).tobytes() + inv.tobytes()
    qd = lambda i: dict(p=[[round(float(c), 4) for c in p] for p in quads[i]['p']], lm=[[round(c, 6) for c in uv] for uv in lm_uv(i)])
    json.dump(dict(parts=meta, tape=[TAPE_W, TAPE_H, TAPE_D], pitch=PITCH, slots=SLOTS, room=[X0, X1, Z0, Z1, H], colliders=[[round(float(c), 3) for c in k] for k in colliders],
        units=[dict(cap=u['cap'], wall=u['wall'], header=qd(u['header'])) for u in units],
        rows=[dict(unit=r['unit'], o=[round(c, 4) for c in r['o']], r=[round(c, 4) for c in r['r']], n=[round(c, 5) for c in r['n']], lm=[[round(c, 6) for c in uv] for uv in lm_uv(r['q'])]) for r in rows],
        posters=[qd(i) for i in posters]), open(f'{OUT}/store.json', 'w'), separators=(',', ':'))
    open(f'{OUT}/store.bin', 'wb').write(blob); print('geometria', len(blob) // 1024, 'KB')
export()

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SPP
sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 5; sc.cycles.sample_clamp_indirect = 4
sc.cycles.use_adaptive_sampling = False
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (0.004, 0.006, 0.015, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
sc.view_settings.view_transform = 'AgX'
if PREVIEW:
    sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 900, 560
    cam.data.angle = math.radians(80)
    import mathutils
    for k, (pos, tgt) in enumerate((((-0.2, 1.62, 5.0), (0.4, 1.35, -2)), ((1.1, 1.6, 2.4), (5.6, 1.4, 4.0)), ((-1.1, 1.6, 1.2), (-2.0, 1.1, -3.5)))):
        cam.location = B(pos); cam.rotation_euler = (mathutils.Vector(B(tgt)) - mathutils.Vector(B(pos))).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{OUT}/preview{k}.png'; bpy.ops.render.render(write_still=True)
    sys.exit()

# --- környezeti kép a tükröződésekhez ---
sc.cycles.use_denoising = True
cam.data.type = 'PANO'; cam.data.panorama_type = 'EQUIRECTANGULAR'
cam.location = B((1.1, 1.6, 2.2)); cam.rotation_euler = (math.radians(90), 0, 0)
sc.render.resolution_x, sc.render.resolution_y = 512, 256
sc.render.image_settings.file_format = 'HDR'; sc.render.filepath = f'{OUT}/env.hdr'; bpy.ops.render.render(write_still=True)

# --- fénytérkép ---
img = bpy.data.images.new('lm', SIZE, SIZE, float_buffer=True, is_data=True)
for m in mats.values():
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n
for ob in (store, pobj): ob.select_set(True); ob.data.uv_layers.active_index = 1; ob.data.uv_layers['lm'].active_render = True
bpy.context.view_layer.objects.active = store
sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False
sc.render.bake.margin = PAD
import time; t0 = time.time()
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=PAD)
px = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(px)
np.save(f'{OUT}/light.npy', px.reshape(SIZE, SIZE, 4)[..., :3].astype(np.float16)); print('bake', round(time.time() - t0), 's')
