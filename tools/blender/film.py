"""Render a detail insert from the animated master, without retiming mechanics.
Use --test for the storyboard, or run without it to render every frame.
"""
from pathlib import Path
import sys, argparse, math
import bpy
from mathutils import Vector

p=argparse.ArgumentParser()
p.add_argument('--test',action='store_true')
p.add_argument('--dir',default='')
p.add_argument('--samples',type=int,default=16)
p.add_argument('--width',type=int,default=1920)
p.add_argument('--phase',choices=['off','on'],default='off')
p.add_argument('--side',choices=['R','L'],default='R')
p.add_argument('--engine',choices=['CYCLES','BLENDER_EEVEE_NEXT'],default='CYCLES')
args=p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
base=Path(__file__).resolve().parents[2] / 'render'
folder=base/(args.dir or 'film-'+args.phase+'-'+args.side)
folder.mkdir(exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(base/'Daytona-675R.blend'))
s=bpy.context.scene
s.render.engine=args.engine
if args.engine=='CYCLES':
    pref=bpy.context.preferences.addons['cycles'].preferences
    pref.compute_device_type='HIP'
    pref.refresh_devices()
    for d in pref.devices:d.use=d.type=='HIP'
    assert any(d.use for d in pref.devices)
    s.cycles.device='GPU'
    s.cycles.samples=args.samples
    s.cycles.use_denoising=True
    s.cycles.max_bounces=4
    s.cycles.use_adaptive_sampling=True
    s.cycles.adaptive_threshold=.04
else:
    s.eevee.taa_render_samples=args.samples
s.render.image_settings.file_format='PNG'
s.render.image_settings.compression=12
s.render.resolution_x=args.width
s.render.resolution_y=round(args.width*9/16)
s.render.resolution_percentage=100
s.render.use_persistent_data=True
s.render.fps=30
cam=s.camera
cam.data.type='PERSP'
cam.data.lens=57
sign=1 if args.side=='R' else -1
name='indicator-'+args.phase+'-'+args.side.lower()
start=next(m.frame for m in s.timeline_markers if m.name.endswith(' '+name))
# A fixed perspective on the final panel transfer. The preceding connector
# release is separately exposed in the annotated interactive procedure.
first=start+(141 if args.phase=='off' else 0)
last=start+(239 if args.phase=='off' else 98)
def view():
    cam.location=(-.64,-2.78*sign,.97)
    cam.rotation_euler=(Vector((.89,-.39*sign,.113))-cam.location).to_track_quat('-Z','Y').to_euler()
view()
s.frame_start=first
s.frame_end=last
print('SHOT',name,first,last,flush=True)
if args.test:
    for i,n in enumerate([first,round(first+(last-first)*.43),round(first+(last-first)*.66),last]):
        s.frame_set(n)
        s.render.filepath=str(folder/f'check-{i}.png')
        bpy.ops.render.render(write_still=True)
else:
    s.render.filepath=str(folder/'frame-')
    s.render.use_overwrite=False
    bpy.ops.render.render(animation=True)
