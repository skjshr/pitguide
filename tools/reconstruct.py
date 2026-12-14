"""Local authoring and QA. No publication, uploads, or reference-image downloads."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
DATA = Path('vehicles/daytona-675r-2014')
VEHICLE = DATA/'vehicle.json'
CONFIG = json.loads(VEHICLE.read_text('utf8'))
PROCEDURES = json.loads((DATA/'procedures.json').read_text('utf8'))
COURSES = [g['key'] for g in PROCEDURES['courses']]
SELECTABLE = {s['id'] for s in PROCEDURES['steps'] if s.get('selectSide')}
SIDES = {g['key']: ('R', 'L') if SELECTABLE.intersection(g['off'] + g['on']) else (None,)
         for g in PROCEDURES['courses']}
PY = Path('.venv/Scripts/python.exe' if os.name=='nt' else '.venv/bin/python')
BLENDER = os.getenv('BLENDER') or shutil.which('blender') or 'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe'
NPM = shutil.which('npm.cmd' if os.name=='nt' else 'npm') or 'npm'
SCENE = 'render/Daytona-675R.blend'
ANGLES = 'profile threequarter side upper left front back front-left rear-left rear-right top under hero'.split()
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--target', choices=['mesh','master','photos','site','movies','all'], default='master')
film_choice=parser.add_mutually_exclusive_group()
film_choice.add_argument('--guides', nargs='+', choices=COURSES, help='movie guides to render, in order (default side)')
film_choice.add_argument('--all-guides', action='store_true', help='render and check every guide, including the combined course')
parser.add_argument('--shots', default=','.join(ANGLES),help='subset for photos, e.g. profile,side')
parser.add_argument('--cpu', action='store_true',help='use CPU for Cycles instead of HIP')
parser.add_argument('--force',action='store_true',help='ignore cache')
parser.add_argument('--dry-run',action='store_true')
parser.add_argument('--compare',action='store_true',help='run private reference QA with photos/all')
parser.add_argument('--port',type=int,default=8038)
parser.add_argument('--samples',type=int,default=20)
parser.add_argument('--width',type=int,default=1920)
args=parser.parse_args()
if (args.guides or args.all_guides) and args.target not in ('movies','all'):
    parser.error('--guides and --all-guides require --target movies or --target all')
film_guides=COURSES if args.all_guides else list(dict.fromkeys(args.guides or ['side']))
angles=list(dict.fromkeys(args.shots.split(',')))
if not set(angles)<=set(ANGLES) or args.samples<1 or args.width<320 or args.width%16 or not 1024<=args.port<=65535:
    parser.error('Invalid angle, samples, width (multiple of 16) or port')
if args.compare and (args.target not in ('all','photos') or not {'profile','threequarter','side','upper'}<=set(angles)):
    parser.error('--compare needs photos or all with profile,threequarter,side,upper')
CACHE=Path('.local/rebuild')/CONFIG['id']
CACHE.mkdir(parents=True,exist_ok=True)
BASE='http://127.0.0.1:'+str(args.port)+CONFIG['route']
OUT=Path('render/cycles')
MOTION=Path('render/procedure')
CAD=Path('public/cad')
LIBS=['tools/media/requirements.txt']
COMMON=[*LIBS,VEHICLE,'tools/media/registration.py']
ENV={**os.environ, 'PYTHON':str(PY.resolve()), 'PYTHONUTF8':'1'}
if not PY.exists():
    raise SystemExit('Install the project virtual environment first. See tools/README.md')

def run(*cmd,**env):
    subprocess.run([str(x) for x in cmd],check=True,env={**ENV,**env})

def hash_files(files):
    result={}
    for path in sorted(map(Path,files)):
        with path.open('rb') as f:
            result[path.as_posix()]=hashlib.file_digest(f,'sha256').hexdigest()
    return result

def task(name, inputs, outputs, cmd, allow=True):
    marker=CACHE/(name+'.json')
    outputs=list(map(Path,outputs))
    valid=all(Path(i).is_file() for i in inputs)
    key={'inputs':hash_files(inputs) if valid else {},'args':list(map(str,cmd))}
    if not args.force and allow and valid and marker.exists() and all(f.is_file() for f in outputs):
        if json.loads(marker.read_text('utf8'))==dict(key,outputs=hash_files(outputs)):
            print('reuse',name,flush=True)
            return False
    print('build',name,flush=True)
    if not args.dry_run:
        if not valid: raise FileNotFoundError([str(i) for i in inputs if not Path(i).is_file()])
        marker.unlink(missing_ok=True)
        run(*cmd)
        if hash_files(inputs)!=key['inputs']: raise RuntimeError('Inputs changed while building '+name)
        if not all(f.stat().st_size for f in outputs): raise RuntimeError('Empty output from '+name)
        tmp=marker.with_suffix('.tmp')
        tmp.write_text(json.dumps(dict(key,outputs=hash_files(outputs)),indent=2),'utf8')
        tmp.replace(marker)
    return True

def meshes(pool):
    skin=[*COMMON,DATA/'contours.json',DATA/'cockpit.json',DATA/'undertray.json','tools/media/contours.py','tools/media/fairings.py','tools/media/returns.py','tools/media/panel_surface.py']
    jobs=[
        ('chassis',[*LIBS,'tools/media/chassis.py','tools/media/road_wheels.py'],[CAD/'chassis.bin',CAD/'chassis-groups.json'],[PY,'tools/media/chassis.py']),
        ('panels',skin,[CAD/'fairing.glb'],[PY,'tools/media/fairings.py']),
        ('dense',skin,['render/master.glb'],[PY,'tools/media/fairings.py','--master']),
        ('cameras',[*COMMON,DATA/'oblique.json',DATA/'front-camera.json','test/camera_fit.py'],['render/photo-cameras.json'],[PY,'test/camera_fit.py'])]
    futures=[pool.submit(task,*job) for job in jobs]
    changes=[f.result() for f in futures]
    return args.dry_run and (changes[0] or changes[2])

def blender(script,*options,opened=False):
    return [BLENDER,'-b',*([SCENE] if opened else []),'-t','8','--python-exit-code','1','--python','tools/blender/'+script+'.py',*options]

def studio(*opts):
    return blender('studio','--',*(['--cpu'] if args.cpu else []),*opts)

def master(deps):
    bridge=['tools/blender/export.mjs','tools/blender/bridge.ts','package-lock.json',DATA/'procedures.json',DATA/'front.json',DATA/'infill.json',DATA/'cockpit.json',DATA/'undertray.json',VEHICLE,
            'render/master.glb',*[CAD/k for k in ['body.bin','index.json','chassis.bin','chassis-groups.json']],
            *[p for p in Path('src').rglob('*.ts') if p.stem not in ['bench','diagram','capture','stage','joint-view','icons','progress','rendering','oem']]]
    changed=task('bridge',bridge,['render/bike.glb','render/tracks.json'],['node','tools/blender/export.mjs'],not deps)
    files=[p for p in Path('tools/blender').glob('*.py') if p.stem not in ['film','check_fit','check_lugs','match']]
    return task('studio',[*files,'render/bike.glb','render/tracks.json'],
                [SCENE,CAD/'detail.glb',OUT/'assemblies.json'],
                studio('--addons','--tracks','--web','--shots','none'),not (args.dry_run and changed))

def photos(dirty):
    # One Blender load and one BVH setup even for a dozen changed angles.
    source=hash_files([SCENE,'tools/blender/studio.py']) if Path(SCENE).exists() else {}
    options=['--samples',args.samples,'--width',args.width]
    spec={'source':source,'options':options,'cpu':args.cpu,'blender':BLENDER}
    pending={}
    for key in angles:
        marker=CACHE/('view-'+key+'.json')
        output=OUT/(key+'.png')
        if not (args.force or dirty) and marker.exists() and output.is_file():
            if json.loads(marker.read_text('utf8'))==dict(spec,outputs=hash_files([output])):
                print('reuse',key)
                continue
        pending[key]=(marker,output)
    if pending:
        print('render',','.join(pending),flush=True)
        if not args.dry_run:
            run(*studio('--open','--shots',','.join(pending),*options))
            for marker,output in pending.values():
                marker.write_text(json.dumps(dict(spec,outputs=hash_files([output]))),'utf8')
    if 'hero' in angles:
        task('poster',[OUT/'hero.png'],['public/hero.webp'],
             ['ffmpeg','-v','error','-y','-i',OUT/'hero.png','-pix_fmt','yuva420p','-c:v','libwebp','-quality','97','public/hero.webp'],
             not (args.dry_run and 'hero' in pending))
    if args.compare and not args.dry_run:
        dest=Path('.local/qa/cycles')
        run('node','test/compare.mjs','--registration=accurate',PITGUIDE_CYCLES_DIR=str(OUT),PITGUIDE_COMPARE_OUT=str(dest))
        run(PY,'test/edge-profile.py','--compare-dir',dest)
        run(PY,'test/projection.py','--compare-dir',dest)
        task('obliques',[SCENE,'render/photo-cameras.json','tools/blender/match.py'],
             ['render/dealer-right.png','render/dealer-left.png','render/dealer-front.png'],blender('match',opened=True))
        run('ffmpeg','-v','error','-y','-i','.local/reference/2014-r-front-threequarter-dealer.jpg','-i',
            'render/dealer-front.png','-filter_complex','hstack','-frames:v','1','-q:v','1',dest/'dealer-front.jpg')
        for side in ['right','left']:
            run('ffmpeg','-v','error','-y','-i',f'.local/reference/2014-r-dealer-{side}-oblique.jpg','-i',
                f'render/dealer-{side}.png','-filter_complex','hstack','-frames:v','1','-q:v','1',dest/f'dealer-{side}.jpg')

def build():
    run(NPM,'run','build')
    run(NPM,'test')

def movies():
    inputs=['tools/render.mjs','out/bench.js','out/index.html','out/bench.css','out/media.js',
            *['out/'+a for a in CONFIG['assets'].values()]]
    # Share one local server and one GPU. Reuse each completed and unchanged
    # movie pair independently, but still decode and check all selected pairs.
    for key, side in ((k, s) for k in film_guides for s in SIDES[k]):
        primary=key=='side'
        folder=MOTION if primary else Path('render/guides')/key
        command=['node','tools/render.mjs','--url',BASE+'?capture=1','--out',MOTION if primary else 'render']
        if not primary: command.extend(['--guide',key])
        variant=key
        if side:
            folder=folder/'sides'/side
            command.extend(['--side',side])
            variant=key+'-'+side
        print('guide',variant,'->',folder,flush=True)
        rendered=task('movies' if primary else 'movies-'+variant,inputs,
             [folder/name for name in ('off.mp4','on.mp4','chapters.json')],command)
        if args.dry_run: continue
        if rendered:
            run('node','test/chapter-keyframes.mjs',PITGUIDE_RENDER_DIR=str(folder))
        run('node','test/movie.mjs',PITGUIDE_RENDER_DIR=str(folder),
            PITGUIDE_MOVIE_QA_DIR='.local/qa/movie' if primary else '.local/qa/guide-films/'+variant)
        if primary:
            run(PY,'test/indicator.py',MOTION/'on.mp4','--chapters',MOTION/'chapters.json')


def browser():
    with (CACHE/'server.log').open('wb') as logfile:
        proc=subprocess.Popen([str(PY),'tools/preview.py'],stdout=logfile,stderr=logfile,env={**ENV,'PITGUIDE_PORT':str(args.port)})
        try:
            for _ in range(40):
                if proc.poll() is not None: raise RuntimeError('Check preview port and '+str(logfile.name))
                try:
                    with urlopen(BASE,timeout=1) as response:
                        if response.status==200: break
                except OSError: time.sleep(.1)
            else: raise RuntimeError('Preview unavailable')
            if proc.poll() is not None: raise RuntimeError('Preview failed')
            if args.target!='movies':
                run(NPM,'run','test:ui',PITGUIDE_URL=BASE)
                run('node','test/diagram.mjs',PITGUIDE_URL=BASE+'cad.html')
                run('node','test/interaction.mjs',PITGUIDE_URL=BASE)
                for test in ('alerts','oem','partviews'):
                    run('node',f'test/{test}.mjs',PITGUIDE_URL=BASE)
                run('node','test/views.mjs',PITGUIDE_URL=BASE+'?capture=1')
                run(PY,'test/fixed_motion.py',os.getenv('PITGUIDE_VIEWS_OUT','.local/qa/views'))
                if args.compare:
                    run('node','test/front.mjs','--compare',PITGUIDE_URL=BASE)
                    parts=Path(os.getenv('PITGUIDE_PARTVIEWS_OUT','.local/qa/partviews'))
                    run(PY,'test/infill_profile.py','--model',parts/'radUpperR/face.png','--detect-model-holes')
                if Path('out/media/chapters.json').is_file():
                    run('node','test/media.mjs',PITGUIDE_URL=BASE)
                    run('node','test/previews.mjs',PITGUIDE_URL=BASE)
            if args.target!='site': movies()
        finally:
            proc.terminate()
            proc.wait()

def pipeline():
    Path('render').mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        dirty=meshes(pool)
        if args.target=='mesh': return
        dirty=master(dirty) and args.dry_run
        site=args.target in ('all','site','movies')
        if not args.dry_run:
            fit=pool.submit(run,*blender('check_fit',opened=True))
            spin=pool.submit(run,BLENDER,'-b',SCENE,'-t','4','--python-exit-code','1','--python','test/pin_spin.py')
            joints=pool.submit(run,BLENDER,'-b',SCENE,'-t','4','--python-exit-code','1','--python','test/joint_tracks.py')
            mounting=pool.submit(run,'node','test/mount-fit.mjs')
            upper_fit=pool.submit(run,'node','test/upper-fit.mjs')
            # The poster is part of the signed asset inventory. Finish
            # writing it before the manifest is hashed during an all run.
            if site and args.target!='all': web=pool.submit(build)
        if args.target in ('photos','all'): photos(dirty)
        if not args.dry_run:
            fit.result()
            spin.result()
            joints.result()
            mounting.result()
            upper_fit.result()
            run(PY,'tools/blender/inspection.py','--coverage')
            if site:
                if args.target=='all': build()
                else: web.result()
                browser()
        elif site:
            print('plan: build, tests and browser QA for',args.target)
            if args.target!='site': movies()

if __name__=='__main__':
    started=time.monotonic()
    lock=Path('.local/rebuild/authoring.lock')
    try:
        with lock.open('x') as f: f.write(str(os.getpid()))
    except FileExistsError:
        raise SystemExit('Authoring lock held by PID '+lock.read_text()+' (see docs/reconstruction.md)')
    try:
        pipeline()
        print('Plan only' if args.dry_run else 'Local run finished, human review required',round(time.monotonic()-started,2),'s')
    finally:
        lock.unlink(missing_ok=True)
