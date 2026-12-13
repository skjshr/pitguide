"""Render the guide clips from the same packed assembly as the interactive viewer."""
import ctypes as ct
import gzip
import json
import math
import struct
from io import BytesIO
from pathlib import Path
from functools import lru_cache

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

renderer = ct.CDLL('./r.so')
renderer.draw.argtypes = [ct.c_int] * 3 + [ct.c_void_p] * 2
renderer.draw.restype = None


def partition(triangles):
    # Keep attached solids together, including those sharing a vertex.
    flat = np.round(triangles[:, :3].reshape(-1, 3) * 20).astype('int64')
    ids = ((flat[:, 0] * 65536 + flat[:, 1]) * 65536 + flat[:, 2])
    _, inv = np.unique(ids, return_inverse=True)
    a, b, c = inv.reshape(-1, 3).T
    size = int(inv.max()) + 1
    graph = coo_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, c])), shape=(size, size))
    count, labels = connected_components(graph, directed=False)
    idx = np.argsort(labels[a])
    for part in np.split(idx, np.cumsum(np.bincount(labels[a]))[:-1]):
        if len(part):
            yield triangles[part]


def load_parts():
    packed = BytesIO(gzip.decompress(Path('out/cad/chassis.bin').read_bytes()))
    n, = struct.unpack('<I', packed.read(4))
    chassis = np.empty((n, 4, 3), 'f')
    chassis[:, :3] = np.frombuffer(packed.read(18*n), '<i2').reshape(n, 3, 3) / 20
    chassis[:, 3] = np.frombuffer(packed.read(3*n), 'u1').reshape(n, 3)
    pieces = []
    for mesh in partition(chassis):
        xyz = mesh[:, :3].reshape(-1, 3)
        x, y, z = xyz.mean(0)
        lo, hi = xyz.min(0), xyz.max(0)
        name = 'frame'
        if x > 1060 and hi[1] < 310:
            name = 'headlight'
        elif 200 < x < 550 and hi[1] < 275 and lo[1] < 160 and len(mesh) > 1000:
            name = 'rearSeat' if x < 300 else 'riderSeat'
        elif hi[0] < 252 and lo[1] > 153 and hi[1] < 330:
            name = 'hanger'
        pieces.append((name, 'C', 'bike', mesh))
    packed = BytesIO(Path('out/cad/body.bin').read_bytes())
    for item in json.loads(Path('out/cad/index.json').read_text()):
        n, t = item['n'], item['t']
        pts = np.frombuffer(packed.read(n*6), '<i2').reshape(n, 3) / 20
        indices = np.frombuffer(packed.read(t*6), '<u2').reshape(t, 3)
        mesh = np.empty((t, 4, 3), 'f')
        mesh[:, :3] = pts[indices]
        mesh[:, 3] = item['c']
        name = item['id']
        if name in ('upper', 'lip', 'arch', 'noseWing', 'tail', 'tailTop'):
            mesh[:, 3] = (234, 239, 244)
        if name in ('lower', 'belly', 'flange', 'trim', 'vent'):
            mesh[:, 3] = (46, 53, 61)
        if name == 'lens':
            mesh[:, 3] = (145, 174, 194)
        pieces.append((name, item['side'], item['g'], mesh))
    return pieces


@lru_cache(None)
def assembly(key):
    static, moving = [], []
    for name, side, group, mesh in parts:
        active = False
        if key in ('side', 'nose') and group in ('rad', 'trim'):
            continue
        if key != 'screen' and name == 'riderSeat':
            continue
        if key == 'side':
            if name == 'frameBolts' and side == 'R':
                continue
            active = group in ('side', 'indicator') and side == 'R'
        elif key == 'nose':
            if group in ('side', 'indicator', 'screen'):
                continue
            active = group == 'nose' or name == 'headlight'
        elif key == 'screen':
            active = name == 'screen'
        elif key == 'tail':
            if name in ('rearSeat', 'hanger', 'tailTop'):
                continue
            active = group == 'tail' and side == 'R'
        mesh = mesh.copy()
        if active:
            if name in ('tailTongue', 'stud', 'hooks'):
                mesh[:, 3] = (255, 172, 26)
            elif name == 'screen':
                mesh[:, 3] = (30, 137, 166)
            elif name == 'lower' or name == 'belly':
                mesh[:, 3] = (73, 86, 101)
            elif name in ('lip', 'flange'):
                mesh[:, 3] = (230, 52, 33)
            elif name in ('upper', 'tail', 'noseWing', 'arch'):
                mesh[:, 3] = (250, 241, 225)
            moving.append(mesh)
        else:
            static.append(mesh)
    return np.concatenate(static), np.concatenate(moving)


def scene(key, a, b, c, width=900, height=540, quality=1.35):
    static, moving = assembly(key)
    moving = moving.copy()
    points = moving[:, :3]
    if key == 'tail':
        points[..., 0] -= a*41
        pivot = np.array([483, 245, 80], 'f')
        tilt, swing = .118*b, .37*c
        points -= pivot
        points[:] = points @ np.array([[math.cos(tilt), math.sin(tilt), 0],
                                        [-math.sin(tilt), math.cos(tilt), 0], [0, 0, 1]], 'f')
        points[:] = points @ np.array([[math.cos(swing), 0, -math.sin(swing)],
                                        [0, 1, 0], [math.sin(swing), 0, math.cos(swing)]], 'f')
        points += pivot + [0, 0, 28*c]
        camera = (315, 184, 30, 1.42, -.12-.18*c, .13+.4*c)
    elif key == 'screen':
        points += [-108 * b - 25 * c, -80*b - 19*c, 0]
        camera = (975, 97, 0, 1.40, .32-.2*b, .14-.10*b)
    elif key == 'nose':
        points[..., 0] += 114*b + 19*c
        camera = (1067, 187, 0, 1.40, .22-.17*b, .2)
    elif key == 'side':
        # Pivot about the upper seam. Translation is schematic, not a measured clearance.
        pivot = np.array([920, 270, 131], 'f')
        tilt = .165*a
        points -= pivot
        points[:] = points @ np.array([[1, 0, 0], [0, math.cos(tilt), math.sin(tilt)],
                                        [0, -math.sin(tilt), math.cos(tilt)]], 'f')
        points += pivot + [-67*b, 0, 82*c]
        camera = (833-42*b, 425, 87, 1.045, .31+.39*a-.57*b+.30*c, .12)
    else:
        raise ValueError(key)
    cx, cy, cz, zoom, az, el = camera
    ca, sa, ce, se = math.cos(az), math.sin(az), math.cos(el), math.sin(el)
    transform = np.array([[ca, sa*se, sa*ce], [0, ce, -se], [-sa, ca*se, ca*ce]], 'f')*zoom
    origin = np.array([cx, cy, cz], 'f')
    center = np.array([width/2, height/2, 0], 'f')
    def project(p):
        return (np.asarray(p, 'f')-origin) @ transform + center
    tris = np.concatenate([static, moving])
    tris[:, :3] = project(tris[:, :3]) * quality
    w, h = round(width * quality), round(height * quality)
    in_scene = ((tris[:, :3, 0].max(1) >= 0) & (tris[:, :3, 0].min(1) < w) &
                (tris[:, :3, 1].max(1) >= 0) & (tris[:, :3, 1].min(1) < h))
    tris = np.ascontiguousarray(tris[in_scene])
    out = np.empty((h, w, 3), dtype='uint8')
    renderer.draw(w, h, len(tris), tris.ctypes.data, out.ctypes.data)
    image = Image.fromarray(out).resize((width, height), Image.Resampling.LANCZOS)
    return image, project


parts = load_parts()
