"""One common axis for crown, fork lip, yoke and sliders. Blender metres."""
from mathutils import Vector

SCALE = 1.375 / 845
# 3856909 p12.11, Daytona 675 R, tube lip above the top yoke.
# The figure's 4 mm dimension belongs to a different variant.
LIP_ABOVE_YOKE = .012
HALF_SPAN = .098   # estimated
AXLE_H, LIP_H, LIP_X = 533,143,937
AXIS = Vector((LIP_X-1105,0,AXLE_H-LIP_H)).normalized()

def fork_point(h, side):
    return Vector((1.375,side*HALF_SPAN,0))+AXIS*((AXLE_H-h)*SCALE/AXIS.z)

def yoke_top(side):
    return fork_point(LIP_H,side)-AXIS*LIP_ABOVE_YOKE
