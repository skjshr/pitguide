"""Manual landmark registration from the axle-normalised 2014 right profile.

Each tuple of three pairs is a cubic span. The two handles describe an edge
tangent, not additional measured points. The radii, transverse sections and
occluded boundaries are estimated. No source image is needed at build time.
"""
from math import ceil, hypot
def trace(first, *spans):
    result=[first]
    for piece in spans:
        if len(piece)==2:
            result.append(piece)
            continue
        a=result[-1]
        b,c,d=piece
        length=sum(hypot(q[0]-p[0],q[1]-p[1]) for p,q in ((a,b),(b,c),(c,d)))
        count=max(4,ceil(length/6))
        for i in range(1,count+1):
            t=i/count;u=1-t
            result.append(tuple(u**3*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t**3*d[k] for k in range(2)))
    return result

from registration import DATA
import json

# The source contains projected coordinates and cubic handles, never photos.
curves = json.loads((DATA / 'contours.json').read_text('utf8'))
upper, lower, slot, sill, duct, rib = (
    trace(*curves[key]) for key in ('upper', 'lower', 'slot', 'sill', 'duct', 'rib')
)
