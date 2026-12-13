"""Record evidence, projected bounds and unknowns of every assembly.

Runs on the Blender authoring scene. All bounds are evaluated from mesh
geometry, never promoted to manufacturer measurements. One entry per moving
part or fixed detail assembly, including materials and hidden-at-rest tools.
"""
from collections import defaultdict
from pathlib import Path
import argparse
import json
import re
import sys

try:
    import bpy
    import mathutils
except ImportError:
    # The coverage CLI and tests run in ordinary Python; inventory requires
    # Blender's scene and math types only when that mode is selected.
    bpy = None
    mathutils = None

ROOT=Path(__file__).resolve().parents[2]
# Only the visible contours of the indicated surfaces have been traced.
# 'layout' denotes guidance about relative arrangement, without an outline fit.
# 'estimate' deliberately carries no photographic validation claim.
EVIDENCE=[
    ('upper|lower|rib|sill|ventBack|duct', '16.27–16.30', 'right profile', 'depth, return lips, thickness, reverse surface'),
    ('flange|hooks|slotBridge|backing|stud|receiver|guard|belly', '16.27–16.30', 'layout', 'location, depth, release clearance'),
    ('radUpper|radLower|trim|reg|harness|blinker|loom', '16.27–16.30', 'layout', 'depth, routing and connectors'),
    ('regulatorBracket', '16.29, 17.29', 'layout', 'T1300048 folded shape, contact faces, bend angles and holes are estimates'),
    ('seatLockDetail', '16.21–16.23', 'layout', 'cable throw, lock shape and orientation'),
    ('tailLoom', '16.21–16.23', 'layout', 'tail lamp wiring route, slack and connector shape'),
    ('noseWing|frontMask|screen|arch|mirror', '16', 'layout', 'screen bow, lamp optics, inner walls'),
    ('seat|passenger|tail|tailBase|tailTop|tailLamp|tailTongue|tailBody|subframe', '16', 'layout', 'lateral contours and mountings'),
    ('frontEar|front|rear|chain', '16', 'layout', 'flanges and fastener locations'),
    ('frontWheel|rearWheel|Wheel hubs|Front twin|Rear disc', 'handbook tire table', 'layout', 'tread, spokes, discs, relief'),
    ('Öhlins|frontSuspension', '12.11', 'right profile', 'fork spacing, slider extent, axle casting'),
    ('rearSuspension', '13.6', 'layout', 'installed length, attachment coordinates and preload'),
    ('frame|engine|tank|swingarm|exhaust|cockpit|drivetrain', '', 'layout', 'lateral sections, obscured interfaces'),
    ('battery|batteryHarness|padbattery-', '17', 'layout', 'battery dimensions and terminal offsets'),
    ('radiator', '', 'installation estimate', 'core dimensions, fin pitch, fan and hose routing were not measured'),
    ('driver-|well-', '', 'estimate', 'illustration of tool axis and original position'),
    ('ex-|seat-|trim-|low-|high-|three-|guard-|two-|indicator-|reg-|both-|battery-', '16–17', 'layout', 'axis, thread, socket, shape and hidden depth')
]

# Evidence pointers are not geometry prescriptions. Provenance/limitations are
# in docs/visual-evidence.md; registered images are derived alignment aids.
SOURCES={
    'catalog-profile': {
        'path': '.local/reference/2014-daytona675r-profile.webp',
        'kind': 'catalog profile', 'strength': 'primary silhouette',
        'limitation': 'product image; no hidden or measured geometry',
    },
    'dealer-right': {
        'path': '.local/reference/2014-r-dealer-right-oblique.jpg',
        'kind': 'used-bike dealer photograph', 'strength': 'oblique corroboration',
        'limitation': 'individual condition and OEM status unverified',
    },
    'dealer-left': {
        'path': '.local/reference/2014-r-dealer-left-oblique.jpg',
        'kind': 'used-bike dealer photograph', 'strength': 'left-side corroboration',
        'limitation': 'individual condition and OEM status unverified',
    },
    'front-owner': {
        'path': '.local/reference/2014-r-front-oblique-owner.jpg',
        'kind': 'owner-listing photograph', 'strength': 'front lighting view',
        'limitation': 'seller claims original 2014 bike; VIN and OEM state unverified',
    },
    'owner-manual': {
        'path': '.local/manual/2014-owners-manual.pdf',
        'kind': 'Triumph owner handbook', 'strength': 'service sequence/specification',
        'limitation': 'not dimensional CAD; apply only to described procedures/specifications',
    },
    'service-manual': {
        'path': '.local/manual/d675-service-manual.pdf',
        'kind': 'Triumph service manual', 'strength': 'service schematic/procedure',
        'limitation': 'drawings are not dimensioned production geometry',
    },
    'front-r-diagram': {
        'path': '.local/manual/suspension-pages/front-r-diagram-411.png',
        'kind': 'service-manual exploded diagram', 'strength': 'front suspension arrangement',
        'limitation': 'exploded layout only; not scale or installed coordinates',
    },
    'rear-r-diagram': {
        'path': '.local/manual/suspension-pages/rear-diagram-451.png',
        'kind': 'service-manual exploded diagram', 'strength': 'rear suspension arrangement',
        'limitation': 'exploded layout only; not scale or installed coordinates',
    },
    'side-off-context': {
        'path': '.local/reference/otbw-img_7677.jpg',
        'kind': 'side-fairing removal context photo', 'strength': 'low-confidence installed context',
        'limitation': 'year and R trim not proven; no close view of radiator or hidden fittings',
    },
    'registered-profile': {
        'path': '.local/qa/cycles/profile-reference-registered.png',
        'kind': 'derived QA registration', 'strength': 'pixel alignment only',
        'limitation': 'derived from catalog profile; not independent physical evidence',
    },
    'visual-evidence-index': {
        'path': 'docs/visual-evidence.md',
        'kind': 'provenance index', 'strength': 'source identity/limitations',
        'limitation': 'documentation, not a geometry source',
    },
}

# The coverage CLI reads the existing assemblies.json and never rebuilds its
# object inventory. Required patterns explicitly allow equivalent assembly
# names where geometry can be combined into one mesh.
GROUPS=[
    {
        'id':'fairing-panels', 'title':'Main fairings and panel contours', 'priority':1,
        'required':[r'^(upper|lower|sill|ventBack|rib|duct|arch|belly)[LR]$',
                    r'^(frontMask|noseWing[LR])$'],
        'sources':['catalog-profile','dealer-right','dealer-left','owner-manual','registered-profile'],
        'reason':'Outer silhouette drives recognition; handbook diagrams support access order only.',
    },
    {
        'id':'front-lighting', 'title':'Front mask, lighting and cockpit', 'priority':1,
        'required':[r'^(frontMask|headlight)$',r'^(blinker|mirror)[LR]$',r'^screenC$',r'^ramAir$'],
        'sources':['catalog-profile','front-owner','dealer-right','owner-manual','registered-profile'],
        'reason':'Prioritize lamp outline, intake, screen and street equipment; hidden optics remain unmeasured.',
    },
    {
        'id':'tail-seat', 'title':'Tank, seats, tail and subframe', 'priority':1,
        'required':[r'^(tank|seat|passenger|tailBody|tailLamp|tailBaseC|tailTopC|subframe)$',
                    r'^tail(Tongue|L|R)'],
        'sources':['catalog-profile','dealer-right','dealer-left','registered-profile'],
        'reason':'Profile establishes broad silhouette; oblique photos corroborate seat and subframe relationships.',
    },
    {
        'id':'engine-drive-cooling', 'title':'Engine, drivetrain, exhaust and cooling', 'priority':2,
        'required':[r'^(engine|drivetrain|chainL|exhaust)$',r'^radiator$'],
        'sources':['catalog-profile','dealer-right','dealer-left','service-manual','side-off-context'],
        'reason':'Exterior photos support cases and exhaust; cooling installation is an estimate without measured dimensions.',
    },
    {
        'id':'chassis-suspension', 'title':'Frame, suspension and swingarm', 'priority':2,
        'required':[r'^(frame|subframe|swingarm|rearSuspension)$',r'^(frontSuspension|Öhlins.*fork.*)$'],
        'sources':['catalog-profile','dealer-right','dealer-left','front-r-diagram','rear-r-diagram','service-manual'],
        'reason':'Service diagrams establish arrangement; installed depth and attachment dimensions are inferred.',
    },
    {
        'id':'wheels-brakes', 'title':'Wheels, tyres and brakes', 'priority':2,
        'required':[r'^(frontWheel|rearWheel)$',r'^(Front twin.*|Rear disc.*|Wheel hubs.*)$'],
        'sources':['catalog-profile','dealer-right','dealer-left','owner-manual','registered-profile'],
        'reason':'Handbook supports tyre specification; photos support visible form, not internal tolerances.',
    },
    {
        'id':'service-electrical', 'title':'Battery, connectors and service hardware', 'priority':3,
        'required':[r'^battery$',r'^harness[LR]$',r'^regL$',r'^regulatorBracketL$'],
        'sources':['owner-manual','service-manual','side-off-context','visual-evidence-index'],
        'reason':'Procedures establish access context; connector dimensions and hidden routes remain estimates.',
    },
]
_GROUP_MEMBER_PATTERNS={
    'fairing-panels': (r'^(frontC|frontEar[LR]|flange[LR]|hooks[LR]|slotBridge[LR]|backing[LR]|trim[LR]|guard[LR])$',),
    'front-lighting': (r'^(frontC|frontEar[LR]|cockpit|indicator[LR])$',),
    'tail-seat': (r'^(tailL|tailR|tailTongue[LR]|tailTopC|tailBaseC|seatLockDetail|tailLoomC)$',),
    'engine-drive-cooling': (r'^(radUpper[LR]|radLowerC|harness[LR]|reg[LR])$',),
    'chassis-suspension': (r'^Öhlins.*fork.*$',),
    'wheels-brakes': (r'^(Front twin.*|Rear disc.*|Wheel hubs.*)$',),
    'service-electrical': (r'^(battery.*|padbattery.*|harness[LR]|loom[LR]|regL|regulatorBracketL|tailLoomC|driver-.*|ex-.*|well-.*|(both|low|high|three|two|guard|lift|hook|trim|seat|indicator|reg)-.*)$',),
}
GROUP_BY_ID={g['id']:g for g in GROUPS}
def identify(name):
    key=name.split('.')[0]
    if key.startswith('padbattery-'):
        return dict(manual='17',profile='layout',unverified='battery dimensions and terminal offsets')
    for pattern,manual,evidence,gaps in EVIDENCE:
        if re.fullmatch('(?:'+pattern+')[LRC]?',key) or any(key.startswith(p) for p in pattern.split('|') if p.endswith('-') or p in ('Öhlins','Front twin','Rear disc','Wheel hubs')):
            if evidence=='right profile' and key.endswith('L'):
                evidence='mirrored estimate'
            return dict(manual=manual,profile=evidence,unverified=gaps)
    return dict(manual='',profile='unknown',unverified='not registered')

def coverage_report(assemblies, root=ROOT):
    """Audit evidence coverage of an existing assemblies.json; never builds geometry."""
    parts=assemblies.get('parts',[])
    ids=[str(p.get('id','')) for p in parts]
    # Intake walls are attached to the two nose shells. An assembly name
    # alone is insufficient evidence of a grille and both tunnel halves.
    integrated={p['id'] for p in parts if 'ramAir' in p.get('features',[])}
    required_ids=ids+(['ramAir'] if {'noseWingR','noseWingL'}<=integrated else [])
    duplicates=sorted({i for i in ids if ids.count(i)>1})
    classified=[]
    for part in parts:
        ident=str(part.get('id',''))
        existing=identify(ident)
        profile=part.get('profile',existing['profile'])
        # Older inventories may predate a taxonomy correction; prefer the
        # current registered class while preserving any non-unknown annotation.
        if profile=='unknown' and existing['profile']!='unknown':
            profile=existing['profile']
        groups=[g['id'] for g in GROUPS if any(re.fullmatch(p,ident) for p in _GROUP_MEMBER_PATTERNS.get(g['id'],()))]
        groups += [g['id'] for g in GROUPS if any(re.fullmatch(p,ident) for p in g['required'])]
        # Explicitly classify by known assembly taxonomy as well as regex group membership.
        if not groups and existing['profile']!='unknown':
            groups=[g['id'] for g in GROUPS if any(term in ident.lower() for term in {
                'fairing-panels':('upper','lower','sill','vent','duct','arch','belly','frontmask','nosewing'),
                'front-lighting':('headlight','blinker','mirror','screen','ramair','cockpit'),
                'tail-seat':('tank','seat','passenger','tail','subframe'),
                'engine-drive-cooling':('engine','drivetrain','chain','exhaust','radiator','reg','harness'),
                'chassis-suspension':('frame','swingarm','suspension','fork','subframe'),
                'wheels-brakes':('wheel','tire','tyre','disc','caliper','brake'),
                'service-electrical':('battery','connector','terminal','driver','well-'),
            }[g['id']])]
        classified.append({'id':ident,'profile':profile,'groups':sorted(set(groups)),
                           'unverified':part.get('unverified',existing['unverified'])})
    unknown=[p['id'] for p in classified if p['profile']=='unknown']
    group_reports=[]
    for group in GROUPS:
        present=[p['id'] for p in classified if group['id'] in p['groups']]
        missing=[pattern for pattern in group['required'] if not any(re.fullmatch(pattern,i) for i in required_ids)]
        sources=[]
        for sid in group['sources']:
            src=SOURCES[sid]; exists=(Path(root)/src['path']).is_file()
            sources.append({'id':sid,**src,'exists':exists})
        group_reports.append({'id':group['id'],'title':group['title'],'priority':group['priority'],
                              'reason':group['reason'],'assemblies':present,'missing_required':missing,
                              'sources':sources,'missing_sources':[s['id'] for s in sources if not s['exists']]})
    return {'basis':'Evidence coverage audit of supplied assembly IDs; no geometry or physical dimensions are inferred.',
            'assembly_basis':assemblies.get('basis','unspecified'),'summary':{'assemblies':len(parts),
            'unclassified':len(unknown),'duplicate_ids':len(duplicates),
            'missing_requirements':sum(len(g['missing_required']) for g in group_reports),
            'missing_sources':len({s for g in group_reports for s in g['missing_sources']})},
            'unclassified_ids':unknown,'duplicate_ids':duplicates,'parts':classified,'groups':group_reports,
            'limitations':['Photographs corroborate visible form only; they do not establish hidden production dimensions.',
                           'Registered comparison images are derived and are not independent physical evidence.',
                           'Radiator installation is estimated; no dimensions, fin pitch, fan or hose routing were measured.']}

def run_coverage(assemblies_path, output_path=None, strict=False, root=ROOT):
    data=json.loads(Path(assemblies_path).read_text(encoding='utf-8'))
    report=coverage_report(data,root)
    # Escape non-ASCII so the offline CLI also works in Windows cp932 consoles.
    serialized=json.dumps(report,ensure_ascii=True,indent=2)
    if output_path:
        Path(output_path).parent.mkdir(parents=True,exist_ok=True)
        Path(output_path).write_text(serialized,encoding='utf-8')
    print(json.dumps(report['summary']) if output_path else serialized)
    return int(strict and (report['summary']['unclassified'] or report['summary']['duplicate_ids'] or
               report['summary']['missing_requirements'] or report['summary']['missing_sources']))

def inventory(scene,target):
    records=defaultdict(list)
    for obj in scene.objects:
        if obj.type!='MESH' or obj.name=='Studio ground':continue
        key=obj.get('assembly') or obj.name.split('.')[0]
        records[key].append(obj)
    output=[]
    for key,objects in sorted(records.items()):
        bounds=[]
        for obj in objects:
            for v in obj.bound_box:
                p=obj.matrix_world@mathutils.Vector(v)
                bounds.append((260+p.x*845/1.375,533-p.z*845/1.375,-p.y*845/1.375))
        ranges=[[round(min(v),2),round(max(v),2)] for v in zip(*bounds)]
        features=[]
        if key in ('noseWingR','noseWingL') and all(any(label in obj.name for obj in objects)
                for label in ('ram-air outer tunnel wall','ram-air inner grille bar','ram-air recessed matte-black back')):
            features.append('ramAir')
        output.append(dict(id=key,features=features,meshes=len(objects),hidden=all(o.hide_render for o in objects),
                           projected_bbox_x_h_depth=ranges,**identify(key)))
    report=dict(basis='Projected object bounding boxes, not physical measurements. Right-side axes rear (260,533), front (1105,533).',parts=output)
    (target/'assemblies.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    missing=[r['id'] for r in output if r['profile']=='unknown']
    print('ASSEMBLIES',len(output),'unclassified',missing,flush=True)
    return output

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--coverage',action='store_true',help='audit an existing assemblies.json without Blender')
    parser.add_argument('--assemblies',default=str(ROOT/'render/cycles/assemblies.json'))
    parser.add_argument('--output',default=str(ROOT/'render/coverage.json'))
    parser.add_argument('--strict',action='store_true',help='exit nonzero if any gap is found')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if bpy is not None and '--' in sys.argv else
                           [] if bpy is not None else None)
    if args.coverage:
        raise SystemExit(run_coverage(args.assemblies,args.output,args.strict))
    if bpy is None:
        parser.error('inventory mode requires Blender; use --coverage for offline audit')
    target=ROOT/'render/cycles'
    target.mkdir(exist_ok=True,parents=True)
    inventory(bpy.context.scene,target)
