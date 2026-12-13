"""Compare beforeAA/afterAA screenshots for visible edge stability.

CPU-only diagnostic. It does not claim to measure physical model quality or
anti-aliasing in isolation: lighting, materials, browser scaling, and camera
changes can affect image edges. ORB registration and explicit comparability
gates expose those confounds. Outputs live under .local/qa/edges/.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parents[1]
QA=ROOT/'.local'/'qa'

def _gray(path: Path) -> np.ndarray:
    return cv2.cvtColor(cv2.imread(str(path),cv2.IMREAD_COLOR),cv2.COLOR_BGR2GRAY)

def _registration(a: np.ndarray,b: np.ndarray) -> tuple[np.ndarray,dict]:
    """Estimate a similarity-like affine transform from robust ORB matches."""
    orb=cv2.ORB_create(nfeatures=2500,scaleFactor=1.2,nlevels=8,edgeThreshold=19,fastThreshold=12)
    ka,da=orb.detectAndCompute(a,None); kb,db=orb.detectAndCompute(b,None)
    if da is None or db is None:
        return np.eye(2,3,dtype=np.float32),dict(keypoints_before=len(ka),keypoints_after=len(kb),matches=0,inliers=0,inlier_ratio=0.,scale=1.,rotation_deg=0.,translation_px=[0.,0.])
    pairs=cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(db,da,k=2)
    good=[m for pair in pairs if len(pair)==2 for m,n in [pair] if m.distance<0.72*n.distance]
    if len(good)<3:
        return np.eye(2,3,dtype=np.float32),dict(keypoints_before=len(ka),keypoints_after=len(kb),matches=len(good),
            inliers=0,inlier_ratio=0.,scale=1.,rotation_deg=0.,translation_px=[0.,0.],
            inlier_reprojection_median_px=None,inlier_reprojection_p95_px=None,inlier_feature_coverage=0.)
    M,mask=cv2.estimateAffinePartial2D(np.float32([kb[m.queryIdx].pt for m in good]),
                                        np.float32([ka[m.trainIdx].pt for m in good]),
                                        method=cv2.RANSAC,ransacReprojThreshold=2.0,maxIters=3000,confidence=.995)
    if M is None: M=np.eye(2,3,dtype=np.float32); inliers=0
    else: inliers=int(mask.sum()) if mask is not None else 0
    scale=math.hypot(float(M[0,0]),float(M[1,0]))
    rotation=math.degrees(math.atan2(float(M[1,0]),float(M[0,0])))
    if M is not None and mask is not None and inliers:
        src=np.float32([kb[m.queryIdx].pt for m in good]);dst=np.float32([ka[m.trainIdx].pt for m in good])
        inlier_mask=mask.ravel().astype(bool)
        residual=np.linalg.norm(cv2.transform(src[:,None,:],M)[:,0,:]-dst,axis=1)[inlier_mask]
        points=src[inlier_mask]
        coverage=float(np.ptp(points[:,0])*np.ptp(points[:,1])/max(1,a.shape[0]*a.shape[1]))
        residual_median=float(np.median(residual));residual_p95=float(np.percentile(residual,95))
    else:
        coverage=0.;residual_median=None;residual_p95=None
    return M,dict(keypoints_before=len(ka),keypoints_after=len(kb),matches=len(good),inliers=inliers,
                  inlier_ratio=inliers/max(1,len(good)),scale=scale,rotation_deg=rotation,
                  translation_px=[float(M[0,2]),float(M[1,2])],
                  inlier_reprojection_median_px=residual_median,inlier_reprojection_p95_px=residual_p95,
                  inlier_feature_coverage=coverage)

def _edge_metrics(gray: np.ndarray) -> dict:
    """Multi-scale edge complexity and local contour roughness, normalized by length."""
    image=gray
    canny0=cv2.Canny(image,70,150,L2gradient=True)
    soft=cv2.GaussianBlur(image,(0,0),0.8)
    canny1=cv2.Canny(soft,70,150,L2gradient=True)
    contours,_=cv2.findContours(canny0,cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE)
    lengths=[]; excess=[]; turn=[]
    for contour in contours:
        p=contour[:,0,:].astype(np.float32)
        n=len(p)
        if n<12: continue
        # Compare the detailed contour length with 3px-spaced samples. The
        # normalized excess catches short pixel-scale zigzags on long edges.
        d=np.linalg.norm(np.roll(p,-1,axis=0)-p,axis=1)
        stride=max(2,min(4,n//8))
        coarse=np.linalg.norm(np.roll(p,-stride,axis=0)-p,axis=1).sum()/stride
        total=float(d.sum())
        if total<24: continue
        lengths.append(total); excess.append(max(0.,total-float(coarse))/total)
        v=np.roll(p,-1,axis=0)-p
        ang=np.arctan2(v[:,1],v[:,0]); delta=np.angle(np.exp(1j*(np.roll(ang,-1)-ang)))
        turn.append(float(np.mean(np.abs(delta))))
    e0=int(np.count_nonzero(canny0)); e1=int(np.count_nonzero(canny1))
    return {'canny_edges_px_sigma0':e0,'canny_edges_px_sigma0_8':e1,
            'edge_persistence_ratio':e1/max(1,e0),
            'contours_over_24px':len(lengths),
            'median_contour_micro_roughness':float(np.median(excess)) if excess else None,
            'median_absolute_turn_rad':float(np.median(turn)) if turn else None,
            'edge_density_per_million_px':e0/max(1,image.size)*1_000_000}

def _viewport_crop(stem: str, image: np.ndarray) -> tuple[np.ndarray,tuple[float,float,float,float]]:
    """Approximate the 3D viewport from the fixed screenshot layout, excluding side UI."""
    h,w=image.shape
    if '-canvas-' in stem:
        box=(0.,0.,1.,1.)
    elif stem.endswith(('-320','-390')) or '-320-' in stem or '-390-' in stem:
        box=(0.,0.,1.,.44)
    else:
        box=(0.,.065,.73,.93)
    x0,y0,x1,y1=box
    return image[int(y0*h):int(y1*h),int(x0*w):int(x1*w)],box

def _crop_pair(before: Image.Image,after: Image.Image, matrix: np.ndarray, box) -> tuple[Image.Image,Image.Image]:
    # Crop to the 3D viewport, preserving native pixels in the first panel;
    # the second is a 2x nearest-neighbor center enlargement for stair-step review.
    a=np.asarray(before.convert('RGB')); b=np.asarray(after.convert('RGB'))
    h,w=a.shape[:2]
    if b.shape[:2]!=(h,w):
        b=cv2.resize(b,(w,h),interpolation=cv2.INTER_AREA if b.shape[1]>w else cv2.INTER_LINEAR)
    aligned=cv2.warpAffine(b,matrix,(w,h),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=(128,128,128))
    x0,y0,x1,y1=box; x0=int(x0*w); x1=int(x1*w); y0=int(y0*h); y1=int(y1*h)
    crop_a=a[y0:y1,x0:x1]; crop_b=aligned[y0:y1,x0:x1]
    def pair(left,right,title):
        hh,ww=left.shape[:2]; out=Image.new('RGB',(ww*2,hh+28),'white')
        out.paste(Image.fromarray(left),(0,28));out.paste(Image.fromarray(right),(ww,28))
        d=ImageDraw.Draw(out);d.text((6,7),'beforeAA '+title,fill='black');d.text((ww+6,7),'afterAA aligned '+title,fill='black')
        return out
    # Detail crop centered on viewport; nearest-neighbor makes individual
    # sampled pixels visible without inventing intermediate values.
    ch,cw=crop_a.shape[:2]; dx,dy=int(cw*.25),int(ch*.25)
    a_zoom=crop_a[dy:ch-dy,dx:cw-dx];b_zoom=crop_b[dy:ch-dy,dx:cw-dx]
    a_zoom=cv2.resize(a_zoom,None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)
    b_zoom=cv2.resize(b_zoom,None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)
    return pair(crop_a,crop_b,'native viewport pixels'),pair(a_zoom,b_zoom,'center detail 2x')

def compare(stem: str, outdir: Path, before_dir: Path, after_dir: Path) -> dict:
    before_path=before_dir/f'{stem}.png'; after_path=after_dir/f'{stem}.png'
    if not before_path.exists() or not after_path.exists():
        return {'view':stem,'status':'not-comparable','reason':'one or both screenshot files are missing'}
    a=_gray(before_path); b=_gray(after_path)
    # Match only features in the 3D viewport, excluding sidebar and chrome.
    if a.shape!=b.shape:
        b_match=cv2.resize(b,(a.shape[1],a.shape[0]),interpolation=cv2.INTER_AREA if b.shape[1]>a.shape[1] else cv2.INTER_LINEAR)
    else: b_match=b
    roi_a,box=_viewport_crop(stem,a); roi_b,_=_viewport_crop(stem,b_match)
    M_local,reg=_registration(roi_a,roi_b)
    # Convert crop-space registration into full screenshot coordinates for preview.
    h,w=a.shape; x0,y0=int(box[0]*w),int(box[1]*h)
    M=M_local.copy(); M[:,2]+=np.array([x0,y0])-M[:,:2]@np.array([x0,y0])
    aligned=cv2.warpAffine(b_match,M,(w,h),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=127)
    roi_b,_=_viewport_crop(stem,aligned)
    metric_a=_edge_metrics(roi_a);metric_b=_edge_metrics(roi_b)
    scale_error=abs(reg['scale']-1); translation=math.hypot(*reg['translation_px'])
    comparable=(reg['matches']>=30 and reg['inlier_ratio']>=.30 and scale_error<=.012 and
                abs(reg['rotation_deg'])<=.5 and translation<=max(5,.01*math.hypot(w,h)) and
                (reg.get('inlier_reprojection_p95_px') or math.inf)<=2.5 and reg.get('inlier_feature_coverage',0)>=.05)
    # A per-frame resize or nontrivial registration means physical edge width
    # is not safely comparable; retain the numbers as diagnostic only.
    status='comparable' if comparable and a.shape==b.shape else 'caution'
    outdir.mkdir(parents=True,exist_ok=True)
    im_a=Image.open(before_path).convert('RGB');im_b=Image.open(after_path).convert('RGB')
    panel,zoom=_crop_pair(im_a,im_b,M,box)
    panel.save(outdir/f'{stem}-viewport.jpg',quality=94)
    zoom.save(outdir/f'{stem}-zoom.jpg',quality=96)
    return {'view':stem,'before':str(before_path.relative_to(ROOT)),'after':str(after_path.relative_to(ROOT)),
            'image_size_before':[int(a.shape[1]),int(a.shape[0])],
            'image_size_after':[int(b.shape[1]),int(b.shape[0])],
            'registration':reg,'status':status,
            'reason':('canvas feature registration is near identity and dimensions match' if status=='comparable' else
                      'camera/viewport similarity is unconfirmed, registration residual is high, or raster dimensions differ; edge metrics are descriptive only'),
            'roi_fraction':list(box),
            'before_metrics':metric_a,'after_metrics':metric_b,
            'delta_after_minus_before':{key:(metric_b[key]-metric_a[key] if isinstance(metric_a[key],(int,float)) else None)
                                        for key in metric_a},
            'comparison_image':str((outdir/f'{stem}-viewport.jpg').relative_to(ROOT)),
            'zoom_image':str((outdir/f'{stem}-zoom.jpg').relative_to(ROOT))}

def main() -> int:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--views',nargs='*',default=None,help='screenshot stems; defaults to matching pairs')
    parser.add_argument('--output',type=Path,default=QA/'edges')
    parser.add_argument('--before-dir',type=Path,default=QA/'beforeAA')
    parser.add_argument('--after-dir',type=Path,default=QA/'afterAA')
    parser.add_argument('--canvas-only',action='store_true',help='only analyze matched *-canvas-*.png files and use their full area')
    args=parser.parse_args()
    args.before_dir=args.before_dir.resolve();args.after_dir=args.after_dir.resolve();args.output=args.output.resolve()
    paired=sorted(p.stem for p in args.before_dir.glob('*.png') if (args.after_dir/p.name).exists())
    canvas_pairs=[s for s in paired if '-canvas-' in s]
    canvas_only=args.canvas_only or bool(canvas_pairs)
    if args.views:
        stems=args.views
        if canvas_only:
            stems=[s for s in stems if '-dom-' not in s]
    else:
        stems=canvas_pairs if canvas_only else [s for s in paired if '-dom-' not in s]
    records=[compare(stem,args.output,args.before_dir,args.after_dir) for stem in stems]
    report={'method':'ORB/RANSAC same-frame check plus multi-scale Canny and contour micro-roughness; CPU only.',
            'interpretation':'Edge counts are not quality scores. Compare only status=comparable; a favorable change is suggestive, not proof AA alone caused it. Different materials/lighting can change detected edges.',
            'metric_details':{'viewport_roi':'desktop x=0..73%, y=6.5..93%; mobile x=0..100%, y=0..44%, based on saved screenshot layout',
                              'canny_thresholds':[70,150],'blur_sigma_px':0.8,
                              'micro_roughness':'median relative contour length excess versus 4-sample chords for detected contours >=24px; higher can reflect edges/materials as well as aliasing',
                              'edge_persistence':'Canny edge count after 0.8px Gaussian blur divided by raw edge count; not an image quality score'},
            'thresholds':{'orb_matches_min':30,'orb_inlier_ratio_min':.30,'scale_error_max':.012,'rotation_deg_max':.5,
                          'translation_px_max':'max(5 px, 1% image diagonal)','reprojection_p95_px_max':2.5,
                          'inlier_feature_coverage_min':.05},
            'input_selection':{'canvas_only':canvas_only,'included':stems,
                               'excluded_dom_files':[s for s in paired if '-dom-' in s]},'comparisons':records}
    path=args.output/'report.json';args.output.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    lines=['# Edge comparison diagnostic','','CPU-only screenshot comparison. Edge counts are measurements, not standalone quality scores.','',
           '| View | Status | Inliers / matches | Scale | Translation px | Micro-roughness before → after | Persistence before → after |',
           '|---|---|---:|---:|---:|---:|---:|']
    for r in records:
        q=r.get('registration',{}); aa=r.get('before_metrics',{});bb=r.get('after_metrics',{})
        rough=lambda d:'n/a' if d.get('median_contour_micro_roughness') is None else f"{d['median_contour_micro_roughness']:.4f}"
        pers=lambda d:f"{d.get('edge_persistence_ratio',0):.3f}"
        lines.append(f"| {r['view']} | {r['status']} | {q.get('inliers',0)} / {q.get('matches',0)} | {q.get('scale',1):.4f} | {math.hypot(*q.get('translation_px',[0,0])):.2f} | {rough(aa)} → {rough(bb)} | {pers(aa)} → {pers(bb)} |")
    lines+=['','## Limits','',report['interpretation'],'Per-view native-pixel viewport comparisons, 2x detail crops, and raw measurements are in this directory.']
    (args.output/'report.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print(f"Wrote {path}, {len(records)} view pairs, and {len(records)*2} comparison images")
    return 0

if __name__=='__main__':
    raise SystemExit(main())
