"""Side panel surface in the registered profile coordinate system.

A profile unit spans 1375/845 mm. Only the wheelbase is a catalog dimension.
All depth and thickness parameters are estimates for visualization.
"""
from math import exp, tanh

from contours import curves, trace
from registration import UNIT_M
from numpy import interp
from bisect import bisect_right
THICKNESS_MM = 2.7
# Estimated clearance around the rendered helix including its crest.
# Side apertures also have a 0.43 mm rolled lip. Not drilling dimensions.
JOINT_HOLE_RADIUS = 3.55 / (UNIT_M * 1000)
FRAME_HOLE_RADIUS = 3.98 / (UNIT_M * 1000)
SEATS = {'upper': (784,379,133), 'lower': (682,570,130.05)}

def smooth(x, a, b):
    t = max(0, min(1, (x-a)/(b-a)))
    return t*t*(3-2*t)

def fold(x, h):
    """Creases fitted between the vent tip, waist and indicator land.

    The real side light catches both sides of each sweep. These are bends
    in the cross-section, not painted highlight strips on the decal.
    """
    # Taper the top fold to the short tip of the blade.
    edge = 255 + .20*(x-822) + .000095*(x-822)**2
    blade = smooth(x, 822, 918) * (1-smooth(x, 991, 1032))
    high = 296 - .244*(x-1002)
    crown = 294 - .035*(x-1002)
    # Along the opening, the lower face climbs into a much tighter edge
    # than the broad flank below. Blend out before the indicator land.
    edge_line = high + (crown-high)*smooth(x, 996, 1018)
    roll = smooth(x, 798, 897)*(1-smooth(h, 312, 328))
    d = blade * (1-smooth(h, edge-5, edge+3)) * (
        2.3*exp(-((h-edge+10)/7)**2) - 1.9*exp(-((h-edge)/3.9)**2))
    d += roll * (4.1*exp(-((h-edge_line-7)/13)**2)
                 - 2.1*exp(-((h-edge_line)/4.6)**2))
    # The kick under the lettering runs into the lower return. Retain
    # the separate fixing seat near (784,379) and the radiator clearances.
    u = h - (384 + .34*(x-824) + .00054*(x-824)**2)
    d += smooth(x,783,843)*(1-smooth(x,896,949))*(
        5.8*exp(-((u-19)/16)**2) - 1.55*exp(-((u-4)/9)**2))
    # Shallow annular stamping around the exposed frame screw.
    r = ((x-784)**2+(h-379)**2)**.5
    return d - 1.38*(1-smooth(r,5.6,9.6))

# The forward edge of the painted wall curls towards the wheel.
# Profile xy is unchanged. Depth follows the *inner* silhouette in the
# dealer-front view, with the turn eased out before the return and base.

_leading = trace(curves['upper'][2][-1], *curves['upper'][3:6])
_edge_x,_edge_h=zip(*_leading)
_lip_h=(292,303,319,332,350,376,401,427,454,480,500,517,540)
_lip_d=(82,88,98,104,108,110,112,112.5,110,105,102,101,101)

def _slopes(h,d):
    # Shape-preserving Hermite interpolation. This surface also runs inside
    # Blender's Python, independently of the mesher's SciPy environment.
    step=[b-a for a,b in zip(h,h[1:])]
    rate=[(b-a)/s for a,b,s in zip(d,d[1:],step)]
    first=rate[0]+step[0]*(rate[0]-rate[1])/(step[0]+step[1])
    slopes=[first]
    for a,b,l,r in zip(rate,rate[1:],step,step[1:]):
        slopes.append(0 if a*b<=0 else 3*(l+r)/((l+2*r)/a+(2*l+r)/b))
    return [*slopes,0]

_lip_slope=_slopes(_lip_h,_lip_d)
def _lip(t):
    k=bisect_right(_lip_h,t)-1
    span=_lip_h[k+1]-_lip_h[k]
    u=(t-_lip_h[k])/span
    v=1-u
    return (_lip_d[k]*v*v*(1+2*u)+_lip_d[k+1]*u*u*(1+2*v)
            +span*u*v*(v*_lip_slope[k]-u*_lip_slope[k+1]))

def front_return(name,x,h,depth):
    if x<755 or h<287:
        return depth
    # The pointed white tip meets the black lower at (920,517). Turn
    # both toward the wheel together, easing out before the belly seam.
    # The shorter dark duct sits behind this curve next to the radiator.
    # Preserve the locating stud land centred at (861,478).
    kick=smooth(x,858,905)*(1-smooth(h,536,623))
    sink=20*smooth(h,415,532)+8*smooth(h,482,527)
    depth-=kick*sink*(smooth(x,868,918) if name=='duct' else 1)
    if h>530 or x<868:
        return depth
    t=max(292,h)
    offset=interp(t,_edge_h,_edge_x)-max(0,h-517)*.25-x
    # Narrow the roll near the tapered end of the upper infill. This
    # preserves the broad face around its two existing attachment points.
    reach=12+6*smooth(t,337,375)-9*smooth(t,392,436)+5*smooth(t,452,483)
    if offset>reach:
        return depth
    fraction=min(1,1-offset/reach)
    blend=smooth(h,288,295)*(1-smooth(h,517,530))
    return depth+(float(_lip(t))-depth)*fraction**2.15*blend

def lateral(name, x, h):
    shoulder = exp(-((h - (305 + .09 * (x - 920))) / 56) ** 2)
    waist = exp(-((h - (424 + .38 * (x - 844))) / 32) ** 2)
    depth = (139 + 17 * shoulder - 9 * waist - .00035 * (x - 851) ** 2
             - .00068 * max(0, x - 1001) ** 2 - 15 * exp(-((h - 616) / 23) ** 2)
             + 2.8 * tanh((h - 375 - .17 * (x - 820) - .00045 * (x - 870) ** 2) / 20))
    if name in ('lower','sill'):
        depth += 1.5 * tanh((h - 599 - .06 * (x - 700)) / 11)
    if name in ('upper','rib','duct'):
        depth += fold(x,h)
    if name == 'duct':
        # Recess the textured yoke behind the white blade. The gap closes
        # at the top tab and along the black return toward the belly.
        throat = 8.4*exp(-((x-897)/62)**2) * (1-smooth(h,309,337))
        leg = smooth(h,355,381) * (1-smooth(h,456,495))
        line = 373 + .424*(x-724)
        depth -= 2.1 + throat + leg*(13*smooth(x,736,855)
                                   + 4.5*exp(-((h-line-10)/7)**2))
    if name == 'rib':
        ramp = smooth(x,745,818)
        depth += -1.25 + 3.42*ramp + 2.45*exp(-((h-335-.16*(x-788))/2.9)**2)
    if name in ('upper','lower','duct','rib'):
        depth=front_return(name,x,h,depth)
    if name in SEATS:
        # Local seating land perpendicular to the fastener axis. Blend the
        # surrounding painted surface back into the registered shoulder.
        cx,ch,level = SEATS[name]
        r = ((x-cx)**2+(h-ch)**2)**.5
        depth = level + (depth-level)*smooth(r,4.6,10.5)
    return depth + {'sill':.48,'ventBack':-15}.get(name,0)
