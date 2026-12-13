"""Render out/hero.webp from the packed guide model. Python, Blender 4.3 + Cycles, Pillow, SciPy."""
from pathlib import Path
from math import cos, sin, pi, radians
from io import BytesIO
import gzip
import json
import os
import struct
import subprocess
import tempfile

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CAD = ROOT / 'out' / 'cad'
AZ, EL = .33, .11
WIDTH = int(os.getenv('POSTER_WIDTH', '2400'))
HEIGHT = round(WIDTH * .55)
SAMPLES = int(os.getenv('POSTER_SAMPLES', '32'))
CENTER = (662, 389, 0)
SPAN = 1360
RENDER = os.getenv('POSTER_TMP')
METAL = (175, 183, 193)
WHITE = (234, 238, 243)
BLACK = (20, 23, 29)
RED = (194, 9, 22)


def triangles():
    with gzip.open(os.getenv('POSTER_CHASSIS', CAD/'chassis.bin'), 'rb') as f:
        for part in ('chassis', 'mirrorR', 'mirrorL'):
            n, = struct.unpack('<I', f.read(4))
            p = np.frombuffer(f.read(n*18), '<i2').reshape(n,3,3) / 20
            c = np.frombuffer(f.read(n*3), 'u1').reshape(n,3)
            for col in np.unique(c, axis=0):
                key = tuple(int(i) for i in col)
                yield part, key, p[(c==col).all(1)]
    color = dict(upper=WHITE, arch=WHITE, tail=WHITE, tailTop=WHITE, noseWing=WHITE,
                 lower=(38,42,48), belly=(38,42,48), vent=BLACK, lip=RED,
                 front=BLACK, frontEar=BLACK, rear=BLACK, chain=BLACK, trim=BLACK,
                 indicatorLens=(246,113,14), screen=(93,115,132), lens=(128,151,166),
                 frameBolts=METAL, rivet=BLACK)
    f = BytesIO((CAD/'body.bin').read_bytes())
    for m in json.loads((CAD/'index.json').read_text()):
        p = np.frombuffer(f.read(m['n']*6),'<i2').reshape(-1,3)/20
        t = np.frombuffer(f.read(m['t']*6),'<u2').reshape(-1,3)
        name = m['id']
        if name in ('hooks','stud','tailTongue'):
            continue
        yield name, color.get(name,tuple(m['c'])), p[t]


def studio():
    import bpy
    import bmesh
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.cycles.sample_clamp_indirect = 3
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = RENDER
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Ambient')
    scene.world.color = (.24,.27,.32)
    target = Vector((CENTER[0],-CENTER[2],-CENTER[1]))/100
    camera = bpy.data.cameras.new('Product camera')
    camera.type = 'ORTHO'
    camera.ortho_scale = SPAN/100
    cam = bpy.data.objects.new('Right front',camera)
    cam.location = target + 40*Vector((sin(AZ)*cos(EL),-cos(AZ)*cos(EL),sin(EL)))
    cam.rotation_euler = (target-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam

    def panel(name,offset,power,width,height,color):
        light = bpy.data.lights.new(name,'AREA')
        light.energy = power
        light.color = color
        light.shape = 'RECTANGLE'
        light.size = width
        light.size_y = height
        obj = bpy.data.objects.new(name,light)
        obj.location = target + Vector(offset)
        obj.rotation_euler = (target-obj.location).to_track_quat('-Z','Y').to_euler()
        scene.collection.objects.link(obj)
    panel('Key',(-3,-6,7),1250,9,3,(1,.98,.95))
    panel('Nose',(9,-3,3),950,2,7,(.85,.92,1))
    panel('Crown',(0,3,7),1300,12,1.35,(.8,.89,1))
    panel('Rim',(-7,2,2),760,2,6,(.8,.9,1))
    panel('Bounce',(0,-6,-3),350,10,1,(.87,.93,1))
    for part,col,tris in triangles():
        a,b,c=col
        mat = bpy.data.materials.new(part)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF').inputs
        gloss, metal, coat = .4,.42,.0
        if min(col)>224:
            gloss, metal, coat = .3,.16,.41
        elif a>150 and b<80:
            gloss, metal, coat = .21,.24,.48
        elif a>=115:
            gloss, metal, coat = .28,.71,.04
        elif min(col)<26:
            gloss, metal, coat = .59,.04,.0
        if part in ('front','rear','frontEar','lower','belly'):
            gloss, metal, coat = .27,.25,.33
        if part in ('lower','belly'):
            gloss, metal, coat = .44,.22,.07
        if part in ('screen','lens'):
            gloss, metal, coat = .11,.18,.5
            shader['Transmission Weight'].default_value = .89
            shader['IOR'].default_value = 1.42
        shader['Roughness'].default_value=gloss
        shader['Metallic'].default_value=metal
        shader['Coat Weight'].default_value=coat
        shader['Base Color'].default_value = [*(np.array(col)/255)**2.2,1]
        # Merge quantized boundaries and smooth only the curved surfaces.
        tris=tris[np.linalg.norm(np.cross(tris[:,1]-tris[:,0],tris[:,2]-tris[:,0]),axis=1)>1e-7]
        pts,ids = np.unique(tris.reshape(-1,3),axis=0,return_inverse=True)
        pts=pts[:,[0,2,1]]*[.01,-.01,-.01]
        mesh=bpy.data.meshes.new(part)
        mesh.from_pydata(pts.tolist(),[],ids.reshape(-1,3).tolist())
        bm=bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        for face in bm.faces:
            face.smooth=True
        for e in bm.edges:
            e.smooth=e.calc_face_angle(pi)<radians(71 if part in ('lower','belly') else 42)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        obj=bpy.data.objects.new(part,mesh)
        scene.collection.objects.link(obj)
    bpy.ops.render.render(write_still=True)


def project(x,y,z):
    x,y,z=x-CENTER[0],y-CENTER[1],z-CENTER[2]
    return (round(WIDTH*.5+(x*cos(AZ)-z*sin(AZ))*WIDTH/SPAN),
            round(HEIGHT*.5+(y*cos(EL)+(x*sin(AZ)+z*cos(AZ))*sin(EL))*WIDTH/SPAN))


def denoise(bike):
    """Guided filter for Cycles builds without OpenImageDenoise."""
    from PIL import Image
    from scipy.ndimage import uniform_filter
    pix = np.array(bike, dtype='f')
    rgb = pix[:,:,:3]
    luma = np.mean(rgb, axis=-1, keepdims=True)
    def mean(a):
        return uniform_filter(a, (5,5,1))
    avg = mean(luma)
    variance = np.maximum(mean(luma*luma)-avg**2, 0)
    a = variance/(variance + 14**2)
    filtered = mean(a)*rgb + mean((1-a)*mean(rgb))
    pix[:,:,:3] = np.where(pix[:,:,3:]>250,filtered,rgb)
    return Image.fromarray(np.clip(pix+.5,0,255).astype('uint8'))


def compose(path):
    from PIL import Image,ImageDraw,ImageFont
    bike=denoise(Image.open(path).convert('RGBA'))
    under=Image.new('RGBA',bike.size)
    # Soft contact shadows on the floor with no backdrop baked into the alpha.
    x,y=np.ogrid[:HEIGHT,:WIDTH]
    for pos,radius,depth,alpha in [((690,726,0),535,34,.35),
                                  ((260,725,0),122,12,.81),((1105,725,0),114,11,.81)]:
        cx,cy=project(*pos)
        dx=(y-cx)*SPAN/WIDTH
        dy=(x-cy)*SPAN/WIDTH-dx*sin(EL)*sin(AZ)/cos(AZ)
        shadow=np.exp(-((dx/radius)**2+(dy/depth)**2)*1.6)*alpha
        layer=Image.new('RGBA',bike.size)
        layer.putalpha(Image.fromarray((shadow*255).astype('uint8')))
        under=Image.alpha_composite(under,layer)
    # Fade the outer penumbra before it reaches the image boundary.
    edge=np.minimum(np.minimum(y,WIDTH-y-1),np.minimum(x,HEIGHT-x-1))
    fade=np.clip(edge/(HEIGHT*.03),0,1)
    under.putalpha(Image.fromarray((np.asarray(under.getchannel('A'))*fade).astype('uint8')))
    for text,pos,w,h,angle,col in [('TRIUMPH',(732,175,120),105,17,-4,BLACK),
                                   ('DAYTONA',(865,379,148),110,13,12,BLACK),
                                   ('675R',(202,134,78),40,10,-11,BLACK)]:
        logo=Image.new('RGBA',(1000,200))
        paint=ImageDraw.Draw(logo)
        file=Path(os.getenv('POSTER_FONT','/usr/share/fonts/truetype/artifacts/montserrat/Montserrat_700Bold_Italic.ttf'))
        font=ImageFont.truetype(str(file),110) if file.exists() else ImageFont.load_default(size=105)
        paint.text((5,5),text,font=font,fill=col,anchor='lt')
        if text.endswith('R'):
            paint.text((5+paint.textlength(text[:-1],font=font),5),'R',font=font,fill=RED,anchor='lt')
        decal=logo.crop(logo.getbbox()).resize((round(w*WIDTH/SPAN),round(h*WIDTH/SPAN)),Image.Resampling.LANCZOS)
        decal=decal.rotate(angle,resample=Image.Resampling.BICUBIC,expand=True)
        cx,cy=project(*pos)
        bike.alpha_composite(decal,(cx-decal.width//2,cy-decal.height//2))
    img=Image.alpha_composite(under,bike)
    if WIDTH>2000:
        img=img.resize((2000,1100),Image.Resampling.LANCZOS)
    img.save(os.environ.get('POSTER_OUTPUT',ROOT/'out'/'hero.webp'),quality=94,method=6)


if __name__=='__main__':
    if RENDER:
        studio()
    else:
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'studio.png'
            subprocess.run(['blender','-b','--factory-startup','--python-exit-code','1','-P',__file__],
                           env={**os.environ,'POSTER_TMP':str(path)},check=True)
            compose(path)
