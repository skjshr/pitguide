"""Render the fitted cameras on a private copy of the saved scene."""
from pathlib import Path
import bpy, json, sys
from mathutils import Matrix, Vector
root=Path(__file__).resolve().parents[2]
params=json.loads((root/'render/photo-cameras.json').read_text())
s=bpy.context.scene
s.cycles.device='CPU'
s.cycles.samples=12
s.cycles.max_bounces=4
s.cycles.use_denoising=True
s.render.resolution_percentage=100
c=s.camera
c.data.type='PERSP'
c.data.sensor_fit='HORIZONTAL'
c.data.sensor_width=36
for name,view in params.items():
    w,h=view['size']
    r=Matrix(view['rotation'])
    c.location=-(r.transposed()@Vector(view['translation']))
    c.rotation_euler=(r.transposed()@Matrix.Diagonal((1,-1,-1))).to_euler()
    c.data.lens=36*view['focal_px']/w
    s.render.resolution_x=w
    s.render.resolution_y=h
    s.render.filepath=str(root/'render'/('dealer-'+name+'.png'))
    bpy.ops.render.render(write_still=True)
