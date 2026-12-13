import assert from 'node:assert/strict'
import { mkdir, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'

// Private QA only. This script reads locally stored third-party reference photos and
// writes all comparisons under .local/qa; it never copies reference material to public output.
const execFileAsync = promisify(execFile)
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const renderDir = path.resolve(project, process.env.PITGUIDE_CYCLES_DIR ?? 'render/cycles')
const output = path.resolve(project, process.env.PITGUIDE_COMPARE_OUT ?? '.local/qa/cycles')
const py = process.env.PYTHON ?? 'python'
// The historical transform is retained only to reproduce old comparisons.
const registration = !(process.argv.includes('--registration=legacy') || process.env.PITGUIDE_REGISTRATION === 'legacy')
const inputs = [
  '.local/reference/2014-daytona675r-profile.webp',
  '.local/reference/2014-r-dealer-right-oblique.jpg',
]
for (const item of inputs) await access(path.join(project, item))
for (const item of ['profile.png', 'threequarter.png', 'upper.png', 'side.png']) await access(path.join(renderDir, item))
await mkdir(output, { recursive: true })

const script = String.raw`
import cv2, numpy as np, os, sys, json
from PIL import Image, ImageDraw, ImageFont
root, out, render_dir, registration = sys.argv[1:5]
def load(rel):
    im = Image.open(os.path.join(root, rel)).convert('RGB')
    return np.array(im)

model = np.array(Image.open(os.path.join(render_dir,'profile.png')).convert('RGB'))
ref = load('.local/reference/2014-daytona675r-profile.webp')
if registration == 'accurate':
    # Source crop centers measured and verified by parent; uncertainty +/-1 px.
    with open(os.path.join(root, 'vehicles/daytona-675r-2014/vehicle.json'),encoding="utf8") as f:
        calibration = json.load(f)['registration']
    ref_axles = np.array(calibration['sourceAxles'], dtype=np.float64)
    # Keep the canonical chassis projection used by all existing model parts.
    # Only reference source pixels are recalibrated in this mode.
    target_axles = np.array([calibration['rear'],calibration['front']], dtype=np.float64)
    # studio.py profile camera is orthographic, center=(.668,0,.236),
    # ortho_scale=2.44. running_gear.py defines rear x=0 and front x=1.375.
    w, h = model.shape[1], model.shape[0]
    rear = np.array([w/2 + (0.0-.668)*w/2.44, h/2 + .236*w/2.44])
    front = np.array([w/2 + (1.375-.668)*w/2.44, h/2 + .236*w/2.44])
    model_axles = np.array([rear, front], dtype=np.float64)
else:
    gray = cv2.cvtColor(model, cv2.COLOR_RGB2GRAY)
    ratio = model.shape[1] / 1440.0
    c = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1.1, round(80*ratio), param1=100, param2=80,
        minRadius=round(100*ratio), maxRadius=round(180*ratio))
    assert c is not None, 'Could not detect model wheel centers; inspect render and update fallback centers.'
    candidates = [x for x in c[0] if 380*ratio < x[1] < 660*ratio and 110*ratio < x[2] < 175*ratio]
    assert len(candidates) >= 2, f'Need two wheel circles; got {candidates}'
    rear = min(candidates, key=lambda x: x[0])[:2]
    front = max(candidates, key=lambda x: x[0])[:2]
    model_axles = np.array([rear, front], dtype=np.float64)
    ref_axles = np.array([[567.,806.],[1451.,820.]], dtype=np.float64)
    target_axles = np.array([[260.,533.],[1105.,533.]], dtype=np.float64)

def register(src, axles):
    delta = axles[1] - axles[0]
    target_delta = target_axles[1] - target_axles[0]
    scale = np.linalg.norm(target_delta) / np.linalg.norm(delta)
    angle = np.arctan2(target_delta[1], target_delta[0]) - np.arctan2(delta[1], delta[0])
    cs, sn = np.cos(angle)*scale, np.sin(angle)*scale
    mat = np.array([[cs,-sn,0],[sn,cs,0]], dtype=np.float64)
    mapped = (mat[:,:2] @ axles[0])
    mat[:,2] = target_axles[0] - mapped
    result = cv2.warpAffine(src, mat, (1280,720), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(238,240,242))
    return result, scale, np.degrees(angle)

mi, ms, ma = register(model, model_axles)
ri, rs, ra = register(ref, ref_axles)
over = cv2.addWeighted(mi, .5, ri, .5, 0)
Image.fromarray(mi).save(os.path.join(out,'profile-model-registered.png'))
Image.fromarray(ri).save(os.path.join(out,'profile-reference-registered.png'))
Image.fromarray(over).save(os.path.join(out,'profile-overlay.png'))

# Crop a common registered zone containing the nose, tank-to-cowl seam, upper side panel,
# indicator, fork shroud and lower fairing tip. Labels/crop are local-only QA material.
box=(620,115,1160,545)
left=Image.fromarray(ri).crop(box).resize((810,645))
right=Image.fromarray(mi).crop(box).resize((810,645))
crop=Image.new('RGB',(1620,690),'#f0f1f3'); crop.paste(left,(0,45)); crop.paste(right,(810,45))
d=ImageDraw.Draw(crop); d.text((12,12),'2014 1000PS reference · registered',fill='#111'); d.text((822,12),'Cycles master · registered',fill='#111')
crop.save(os.path.join(out,'main-cowl-side-by-side.png'))

def contain(im, size):
    image=Image.fromarray(im); image.thumbnail(size,Image.Resampling.LANCZOS); return image
# Three-quarter is compared to an actual 2014 R right-side dealer photo. Keep this unregistered:
# camera pose and lens are not known, so side-by-side is qualitative only.
actual=Image.open(os.path.join(root,'.local/reference/2014-r-dealer-right-oblique.jpg')).convert('RGB')
render=Image.open(os.path.join(render_dir,'threequarter.png')).convert('RGB')
cell=(720,480); sheet=Image.new('RGB',(1440,520),'#eef0f3')
for im, x in ((actual,0),(render,720)):
    im.thumbnail(cell,Image.Resampling.LANCZOS); sheet.paste(im,(x+(720-im.width)//2,32+(480-im.height)//2))
d=ImageDraw.Draw(sheet); d.text((12,10),'Actual 2014 Daytona 675R · dealer right oblique',fill='#111'); d.text((732,10),'Cycles three-quarter render · pose not calibrated',fill='#111')
sheet.save(os.path.join(out,'threequarter-side-by-side.jpg'),quality=92)

# Four render views, useful as a traceable record of the exact review inputs.
views=['profile','threequarter','upper','side']; grid=Image.new('RGB',(1440,900),'#eef0f3'); d=ImageDraw.Draw(grid)
for i,name in enumerate(views):
    im=Image.open(os.path.join(render_dir,name+'.png')).convert('RGB'); im.thumbnail((700,410),Image.Resampling.LANCZOS)
    x=(i%2)*720+(720-im.width)//2; y=(i//2)*450+30+(410-im.height)//2
    grid.paste(im,(x,y)); d.text(((i%2)*720+12,(i//2)*450+8),name,fill='#111')
grid.save(os.path.join(out,'cycles-four-views.jpg'),quality=92)

with open(os.path.join(out,'registration.txt'),'w',encoding='utf8') as f:
    model_label = os.path.relpath(os.path.join(render_dir,'profile.png'), root)
    f.write(f'Private QA only. Reference: 1000PS 2014 Daytona 675R profile, .local/reference/2014-daytona675r-profile.webp. Model: {model_label}.\n')
    f.write(f'Registration mode: {registration}.\n')
    f.write(f'Model axle centers ({"studio.py analytical camera projection" if registration == "accurate" else "Hough"}): rear=({rear[0]:.2f},{rear[1]:.2f}), front=({front[0]:.2f},{front[1]:.2f}); source wheelbase={np.linalg.norm(model_axles[1]-model_axles[0]):.2f}px.\n')
    f.write(f'Reference axle nut centers: rear=({ref_axles[0,0]:.1f},{ref_axles[0,1]:.1f}), front=({ref_axles[1,0]:.1f},{ref_axles[1,1]:.1f}); source wheelbase={np.linalg.norm(ref_axles[1]-ref_axles[0]):.1f}px.\n')
    f.write(f'Both mapped to corrected 1280x720 anchors rear=({target_axles[0,0]:.1f},{target_axles[0,1]:.1f}), front=({target_axles[1,0]:.1f},{target_axles[1,1]:.1f}).\n')
    f.write(f'Model transform: scale={ms:.5f}, rotation={ma:.3f}deg; reference transform: scale={rs:.5f}, rotation={ra:.3f}deg.\n')
    f.write('Registration is for silhouette QA only; it removes source camera scale and roll. It is not a dimensional measurement. Accurate mode uses measured axle nut centers (reference uncertainty +/-1 px), and the analytic model projection assumes the studio.py orthographic profile camera. Reference is a catalog/studio view; dealer oblique photo is used for three-quarter qualitative corroboration only.\n')
print(f'model_axles={model_axles.tolist()} source_wheelbase={np.linalg.norm(model_axles[1]-model_axles[0]):.1f}px')
print(f'registration scales model={ms:.5f}, reference={rs:.5f}; rotation model={ma:.3f}, reference={ra:.3f} degrees')
print(f'Wrote private comparisons to {out}')
`

const { stdout, stderr } = await execFileAsync(py, ['-c', script, project, output, renderDir, registration ? 'accurate' : 'legacy'], {
  cwd: project,
  maxBuffer: 4 * 1024 * 1024,
})
assert.match(stdout, /Wrote private comparisons/)
process.stdout.write(stdout)
if (stderr.trim()) process.stderr.write(stderr)
