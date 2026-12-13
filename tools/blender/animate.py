"""Bring the same sampled object transforms as the browser into Blender.
One timeline, 30 fps. Timestamps are local to each procedure. Visibility keys
are held. New exports retain every changed frame so fast tool rotations keep
their winding. Older exports can still have 3-frame sample intervals. No camera movement is baked into the part motion.
"""
import bpy
from mathutils import Quaternion

def animate(scene,tracks):
    stride=tracks.get('stride',3)
    names=tracks['rest']
    objs={name:bpy.data.objects[name] for name in names}
    for obj in objs.values():obj.rotation_mode='QUATERNION'
    last={}
    morph_tracks=tracks.get('morphs')
    morph_keys={}
    morph_last={}
    if morph_tracks:
        for name,values in morph_tracks['rest'].items():
            obj=objs.get(name)
            shape_keys=getattr(getattr(obj,'data',None),'shape_keys',None) if obj else None
            if shape_keys is None:
                raise RuntimeError(f'Morph track {name!r} has no imported Blender shape keys')
            blocks=shape_keys.key_blocks
            if len(blocks)-1<len(values):
                raise RuntimeError(f'Morph track {name!r} has {len(values)} channels but Blender imported only {len(blocks)-1}')
            # GLTF imports Basis first; target names may vary, order is the bridge contract.
            morph_keys[name]=list(blocks)[1:1+len(values)]
    def insert(name,values,frame):
        ob=objs[name]
        x,y,z,qx,qy,qz,qw,visible=values
        prev=last.get(name)
        if not prev or prev[1][:7]!=values[:7]:
            if prev and frame-prev[0]>stride:
                for channel in ('location','rotation_quaternion'):ob.keyframe_insert(channel,frame=frame-1)
            ob.location=(x,-z,y)
            q=Quaternion((qw,qx,-qz,qy))
            if ob.rotation_quaternion.dot(q)<0:q.negate()
            ob.rotation_quaternion=q
            for channel in ('location','rotation_quaternion'):ob.keyframe_insert(channel,frame=frame)
        if '.' not in name and (not prev or prev[1][7]!=visible):
            for child in [ob,*ob.children_recursive]:
                if child.type!='MESH':continue
                child.hide_render=child.hide_viewport=not bool(visible)
                for channel in ('hide_render','hide_viewport'):child.keyframe_insert(channel,frame=frame)
        last[name]=(frame,values)
    def insert_morph(name,values,frame):
        blocks=morph_keys[name]
        if len(values)>len(blocks):
            raise RuntimeError(f'Morph track {name!r} exceeds imported shape key count')
        for index,value in enumerate(values):
            # Adjacent samples can finish one edge while starting the other.
            # The last authored key is independent for each shape.
            prev=morph_last.get((name,index))
            if prev is None or prev[1]!=value:
                block=blocks[index]
                if prev and frame-prev[0]>stride:
                    block.value=float(prev[1])
                    block.keyframe_insert(data_path='value',frame=frame-1)
                block.value=float(value)
                block.keyframe_insert(data_path='value',frame=frame)
                morph_last[name,index]=(frame,value)
    base=0
    for phase in ('off','on'):
        chapters=tracks['phases'][phase]
        first=chapters[0]['keys'][0][1]
        for name,values in names.items():
            insert(name,first.get(name,values),base+1)
        if morph_tracks:
            morph_chapters=morph_tracks['phases'][phase]
            first_morph={}
            if morph_chapters and morph_chapters[0]['keys'] and morph_chapters[0]['keys'][0][0]==0:
                first_morph=morph_chapters[0]['keys'][0][1]
            for name,values in morph_tracks['rest'].items():
                insert_morph(name,first_morph.get(name,values),base+1)
        for i,chapter in enumerate(chapters):
            start=base+chapter['start']
            scene.timeline_markers.new(phase+' %02d '%(i+1)+chapter['id'],frame=start)
            for offset,changes in chapter['keys']:
                for name,values in changes.items():insert(name,values,start+offset)
            if morph_tracks:
                for offset,changes in morph_chapters[i]['keys']:
                    for name,values in changes.items():insert_morph(name,values,start+offset)
        base+=sum(c['count'] for c in chapters)
    scene.frame_start=1;scene.frame_end=base
    for action in bpy.data.actions:
        # Blender 4.4 shares an action between transforms and shape keys.
        # The legacy fcurves accessor only exposes the first slot.
        curves=(c for layer in action.layers for strip in layer.strips
                for bag in strip.channelbags for c in bag.fcurves) if getattr(action,'layers',None) else action.fcurves
        for channel in curves:
            for key in channel.keyframe_points:
                key.interpolation='CONSTANT' if channel.data_path.startswith('hide_') else 'LINEAR'
    scene.frame_set(1)
    print('Animated',len(objs),'object tracks',base,'frames',len(scene.timeline_markers),'markers',flush=True)
