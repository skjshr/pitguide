"""Build or render the Daytona authoring scene, local assets only.
Blender 4.4, Cycles. World is metres, dimensions displayed in millimetres.
"""
import bpy, math, json, sys, argparse, os
from pathlib import Path
from mathutils import Vector, Quaternion
from math import radians

root = Path(__file__).resolve().parents[2]
out = root / 'render'
sys.path.insert(0,str(Path(__file__).parent))
args = argparse.ArgumentParser()
args.add_argument('--shots',default='threequarter,profile,side')
args.add_argument('--samples',type=int,default=24)
args.add_argument('--width',type=int,default=1600)
args.add_argument('--cpu',action='store_true')
args.add_argument('--addons',action='store_true')
args.add_argument('--tracks',action='store_true')
args.add_argument('--web',action='store_true')
args.add_argument('--open',action='store_true')
args.add_argument('--dir',default='cycles')
opt=args.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
target=out / opt.dir
target.mkdir(parents=True,exist_ok=True)
scene=bpy.context.scene
blend=out/'Daytona-675R.blend'
def look(o,at):
    o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()
def light(name,p,at,w,width,height,color):
    a=bpy.data.lights.new(name,'AREA')
    a.shape='RECTANGLE'
    a.size=width
    a.size_y=height
    a.energy=w
    a.color=color
    o=bpy.data.objects.new(name,a)
    scene.collection.objects.link(o)
    o.location=p
    look(o,at)
def finish():
    for o in list(scene.objects):
        if o.type!='MESH': continue
        name=o.name
        for m in o.data.materials:
            if not m or not m.use_nodes: continue
            nodes=m.node_tree.nodes
            link=m.node_tree.links.new
            bs=nodes.get('Principled BSDF')
            if not bs: continue
            def put(k,val): bs.inputs[k].default_value=val
            if name.startswith(('upper','tailR','tailL','tailTop','arch','tank')) or m.name.startswith('pearl nose shell'):
                put('Coat Weight',.08 if name=='tank' else .165)
                if name=='tank': put('Specular IOR Level',.18)
                put('Coat Roughness',.12)
                put('Metallic',.06)
                put('Roughness',.27 if name=='tank' else .31)
            if name.startswith(('lower','sill','ventBack','duct','rib')):
                put('Metallic',.09)
                put('Roughness',.46)
                put('Coat Weight',.018)
                put('Specular IOR Level',.19)
            if name.startswith(('screen','noseWing')) and bs.inputs['Alpha'].default_value<.5:
                put('Transmission Weight',.74)
                put('Base Color',(.83,.91,.98,1))
                put('IOR',1.18)
                put('Specular IOR Level',.13)
                # The thin headlamp cover should transmit the reflector
                # detail. Preserve the stronger tint of the windscreen.
                put('Roughness',.048 if name.startswith('noseWing') else .14)
                put('Alpha',.065 if name.startswith('noseWing') else .24)
                put('Metallic',.01)
            if name in ('frontWheel','rearWheel','seat','passenger','engine','exhaust','frame','frontSuspension') or name.startswith(('trim','frontC','rearC','lower')):
                p=nodes.new('ShaderNodeTexCoord')
                n=nodes.new('ShaderNodeTexNoise')
                n.inputs['Scale'].default_value=425 if name in ('seat','passenger') else 760
                n.inputs['Detail'].default_value=3
                b=nodes.new('ShaderNodeBump')
                b.inputs['Distance'].default_value=.00014
                b.inputs['Strength'].default_value=.27 if name in ('seat','passenger') else .10
                link(p.outputs['Generated'],n.inputs['Vector'])
                link(n.outputs['Fac'],b.inputs['Height'])
                link(b.outputs['Normal'],bs.inputs['Normal'])
                p.location=(-930,-570);n.location=(-710,-550);b.location=(-297,-445)
            if name in ('frame','engine','exhaust','frontSuspension','subframe','rearSuspension'):
                put('Metallic',.66 if name!='subframe' else .19)
                put('Roughness',.28 if name not in ('engine','frame') else .39)
            if name=='subframe':
                put('Coat Weight',.17)
                put('Coat Roughness',.24)
            if name in ('rearC','frontC','frontEarR','frontEarL'):
                put('Metallic',.04)
                put('Roughness',.56)
                put('Specular IOR Level',.095)
            if name in ('frontC','frontEarR','frontEarL'):
                # Gloss clear over the carbon weave, including the return lip.
                put('Roughness',.32)
                put('Coat Weight',.36)
                put('Coat Roughness',.22)
            if name in ('frontWheel','rearWheel'):
                put('Roughness',.66)
                put('Metallic',.18)
            if name in ('seat','passenger'):put('Roughness',.71)
            if name in ('seat','passenger','frame','engine','subframe','swingarm','rearSuspension','frontWheel','rearWheel') or name.startswith(('tailBase','frontEar','trim','belly')):
                put('Specular IOR Level',.135)
                if name in ('frame','swingarm','engine'):
                    put('Metallic',.45)
        if name.startswith(('upper','lower','ventBack','duct','sill')):
            o['precision']='inferred 2.7 mm skin, not a measured part'
            o['panel_thickness_mm_estimate']=2.7
        if name in ('seat','tank','passenger'):
            sub=o.modifiers.new('Surface refinement','SUBSURF')
            sub.levels=1;sub.render_levels=1
        if name in ('frame','engine','subframe','exhaust','frontSuspension','rearSuspension','swingarm'):
            b=o.modifiers.new('Edge highlights','BEVEL')
            b.width=.64;b.segments=3;b.limit_method='ANGLE';b.angle_limit=.65
            b.use_clamp_overlap=True
def build():
    global scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    scene.unit_settings.length_unit='MILLIMETERS'
    scene.unit_settings.scale_length=1
    scene['wheelbase_mm_reference']=1375
    scene['scale_source']='Rider profile calibration, projected wheel centres 845 units apart'
    scene['scope']='2014 Daytona 675R VIN 564948+ stock road, estimated reconstruction, no measured hidden interfaces'
    bpy.ops.import_scene.gltf(filepath=str(out/'bike.glb'),merge_vertices=True)
    bpy.context.view_layer.update()
    finish()
    baseline=set(bpy.data.objects)
    if opt.addons:
        from fasteners import enhance as fasteners
        from running_gear import enhance as running_gear
        from engine import enhance as engine
        from cockpit import enhance as cockpit
        from exhaust import enhance as exhaust
        from swingarm import enhance as swingarm
        from shock import enhance as shock
        from left_drive import enhance as left_drive
        fasteners();running_gear();engine();cockpit();exhaust();swingarm();shock();left_drive()
        bpy.context.view_layer.update()
        extras=[o for o in scene.objects if o not in baseline]
        for o in extras:
            if o.name.startswith('Cockpit |'):o.name='cockpit.'+o.name[10:]
            if o.type in ('CURVE','FONT'):
                deps=bpy.context.evaluated_depsgraph_get()
                mesh=bpy.data.meshes.new_from_object(o.evaluated_get(deps))
                src=o.name
                o.name=src+' source'
                replacement=bpy.data.objects.new(src,mesh)
                replacement.matrix_world=o.matrix_world.copy()
                scene.collection.objects.link(replacement)
                bpy.data.objects.remove(o,do_unlink=True)
        extras=[o for o in scene.objects if o not in baseline]
        if opt.web:
            bpy.ops.object.select_all(action='DESELECT')
            for o in extras: o.select_set(True)
            bpy.ops.export_scene.gltf(filepath=str(root/'public/cad/detail.glb'),use_selection=True,export_format='GLB',export_apply=True,export_yup=True)
        for o in extras:
            if o.parent: continue
            parent=bpy.data.objects.get(o.name.split('.')[0])
            if parent and parent!=o and parent in baseline:
                o.parent=parent
                o.matrix_parent_inverse=parent.matrix_world.inverted()
    # Link unmodified meshes to the physical motion track. Visibility is
    # inherited through the shot graph, including screws made of many meshes.
    for o in list(scene.objects):
        if o.parent and o.parent.name=='PITGUIDE-mm':
            for m in [o,*o.children_recursive]:
                m['assembly']=o.name
                if o.name.startswith(('driver-','well-','guard','hooks','tailTongue')):
                    m.hide_render=True
                    m.hide_viewport=True
    scene.world=bpy.data.worlds.new('Graphite studio')
    scene.world.use_nodes=True
    bg=scene.world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value=(.17,.196,.235,1)
    bg.inputs[1].default_value=.48
    # Seamless curved cyclorama. Every camera sees the same real contact
    # surface under the tyres, including the near-horizontal front view.
    verts=[];faces=[]
    rings=[(.01,-.313),(3.9,-.313)]
    rings.extend((3.9+1.9*math.sin(i*math.pi/48),1.587-1.9*math.cos(i*math.pi/48)) for i in range(1,25))
    rings.append((5.8,8))
    for i,(r,z) in enumerate(rings):
        for j in range(100):
            theta=math.tau*j/100
            verts.append((.68+r*math.cos(theta),r*math.sin(theta),z))
            if i:
                a=(i-1)*100+j;b=(i-1)*100+(j+1)%100
                faces.append((a,a+100,b+100,b))
    faces.append(tuple(range(100)))
    geo=bpy.data.meshes.new('Studio sweep')
    geo.from_pydata(verts,[],faces)
    for f in geo.polygons:f.use_smooth=True
    floor=bpy.data.objects.new('Studio ground',geo)
    scene.collection.objects.link(floor)
    m=bpy.data.materials.new('Graphite concrete')
    m.use_nodes=True
    bs=m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=(.067,.081,.103,1)
    bs.inputs['Roughness'].default_value=.39
    bs.inputs['Metallic'].default_value=.22
    floor.data.materials.append(m)
    # 120/70 front and 180/55 rear tires have different nominal radii.
    # Both axle centres share Z=0 in the assembly convention.
    for v in geo.vertices: v.co.z+=.015*v.co.x/1.375-.0019
    # Use a white cyclorama for registered profile comparisons. Camera
    # rays encounter white while the paint reflects the actual softboxes.
    m.use_fake_user=True
    paper=m.copy()
    paper.name='Profile cyclorama'
    nodes=paper.node_tree.nodes
    links=paper.node_tree.links
    path=nodes.new('ShaderNodeLightPath')
    mix=nodes.new('ShaderNodeMixShader')
    white=nodes.new('ShaderNodeEmission')
    white.inputs[1].default_value=11
    links.new(path.outputs['Is Camera Ray'],mix.inputs[0])
    links.new(nodes['Principled BSDF'].outputs[0],mix.inputs[1])
    links.new(white.outputs[0],mix.inputs[2])
    links.new(mix.outputs[0],nodes['Material Output'].inputs['Surface'])
    paper.use_fake_user=True
    # Orthographic rays starting below the ground plane must see the
    # same backdrop as those that intersect the sweep.
    w=scene.world.node_tree
    mix=w.nodes.new('ShaderNodeMixShader')
    lp=w.nodes.new('ShaderNodeLightPath')
    wall=w.nodes.new('ShaderNodeBackground')
    wall.name='Profile background'
    wall.inputs[0].default_value=(1,1,1,1)
    wall.inputs[1].default_value=11
    w.links.new(lp.outputs['Is Camera Ray'],mix.inputs[0])
    w.links.new(bg.outputs[0],mix.inputs[1])
    w.links.new(wall.outputs[0],mix.inputs[2])
    w.links.new(mix.outputs[0],w.nodes.get('World Output').inputs[0])
    light('Overhead',(0.6,-.14,2.42),(.77,0,.03),135,2.53,1.14,(1,.99,.97))
    light('Key',(1.97,-2.3,1.43),(.87,0,.19),101,1.75,.53,(1,.93,.86))
    light('Edge',(-.32,1.49,1.30),(.58,0,.22),228,2.42,.23,(.78,.874,1))
    light('Softbox',(-.95,-1.36,.73),(.30,0,.19),58,.61,1.4,(.91,.965,1))
    light('Front slit',(2.43,.66,.62),(1.36,0,.18),58,.18,1.03,(.98,.98,1))
    light('Wheel fill',(.6,-1.74,.045),(.91,0,.16),21,1.44,.33,(.74,.88,1))
    light('Underbody',(.62,0,-1.69),(.71,0,-.17),89,1.52,.58,(.96,.98,1))
    bpy.ops.object.camera_add()
    scene.camera=bpy.context.object
    scene.camera.data.clip_start=.005
    scene.camera.data.clip_end=200
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.render.fps=30
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    bpy.context.preferences.filepaths.save_version=0
def setup():
    scene.render.engine='CYCLES'
    if not opt.cpu:
        pref=bpy.context.preferences.addons['cycles'].preferences
        pref.compute_device_type='HIP'
        pref.refresh_devices()
        for d in pref.devices:
            d.use=d.type=='HIP'
            if d.use:print('HIP device',d.name,flush=True)
        assert any(d.use for d in pref.devices),'No HIP device, specify --cpu for a CPU render'
    scene.cycles.device='CPU' if opt.cpu else 'GPU'
    scene.cycles.samples=opt.samples
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=7
    scene.cycles.transmission_bounces=5
    scene.render.resolution_percentage=100
    scene.render.resolution_x=opt.width
    scene.render.resolution_y=round(opt.width*9/16)
    scene.render.use_persistent_data=True

# Perspective camera matching is provisional. Only the profile uses an
# orthographic camera and the published reference scale for direct comparison.
shots={
'threequarter':((3.35,-3.94,1.53),(.70,0,.224),72),
'hero':((2.86,-4.84,1.16),(.694,0,.206),72),
'profile':((.668,-3.5,.236),(.668,0,.236),0),
'left':((.668,3.5,.236),(.668,0,.236),0),
'front':((4.5,0,.52),(1.05,0,.24),48),
'back':((-3.5,.04,.69),(.26,0,.24),51),
'front-left':((3.34,3.81,1.18),(.70,0,.224),71),
'rear-left':((-2.53,3.28,1.41),(.64,0,.23),66),
'rear-right':((-2.53,-3.28,1.41),(.64,0,.23),66),
'side':((1.58,-2.09,.46),(.94,-.08,.144),62),
'upper':((1.75,-1.49,.64),(1.11,-.19,.295),71),
'top':((.69,-.0001,4.96),(.69,0,0),0),
'under':((.69,-.0001,-4.96),(.69,0,0),0),
}
def setshot(key):
    cam=scene.camera
    pos,centre,lens=shots[key]
    cam.location=pos;look(cam,centre)
    cam.data.type='PERSP' if lens else 'ORTHO'
    cam.data.lens=lens or 64
    cam.data.ortho_scale=2.44
    floor=scene.objects['Studio ground']
    floor.hide_render=key=='under'
    scene.render.film_transparent=key=='hero'
    scene.render.image_settings.color_mode='RGBA' if key=='hero' else 'RGB'
    floor.is_shadow_catcher=key=='hero'
    profile=key in ('profile','left')
    scene.world.node_tree.nodes['Profile background'].inputs[1].default_value=11 if profile else .04
    floor.data.materials[0]=bpy.data.materials['Profile cyclorama' if profile else 'Graphite concrete']
    scene.view_settings.exposure=-.06 if profile else -.14
    scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.19,.174,.164,1) if profile else (.17,.196,.235,1)
    for light in scene.objects:
        if light.type=='LIGHT':
            if 'studio_power' not in light: light['studio_power']=light.data.energy
            light.data.energy=light['studio_power']*(.4 if profile and light.name in ('Wheel fill','Edge') else 1)
    scene.objects['Underbody'].hide_render=key!='under'
    scene.render.filepath=str(target/(key+'.png'))
if opt.open:
    bpy.ops.wm.open_mainfile(filepath=str(blend))
    scene=bpy.context.scene
else:build()
setup()
if not opt.open:
    setshot('threequarter')
    if opt.tracks:
        from animate import animate
        animate(scene,json.loads((out/'tracks.json').read_text('utf8')))
    from inspection import inventory
    inventory(scene,target)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
for key in opt.shots.split(','):
    if key=='none':continue
    setshot(key)
    print('Cycles shot',key,flush=True)
    bpy.ops.render.render(write_still=True)
