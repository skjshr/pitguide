"""Estimate uncalibrated photo cameras for silhouette QA.

These correspondences belong to a particular photo pair, not a component spec.
Fit the camera without distorting the model, hold out the cowl/decals. Results
include the joint error of modelling, pixel selection and assumed optics.
No images are republished by this script.
"""
import json
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

root=Path(__file__).resolve().parents[1]
# [identifier, X, image H, lateral absolute distance, u, v, fit]
# Secondary angles in docs/visual-evidence.md, 900x626 and 900x597.
import sys
sys.path.insert(0,str(root / "tools/media"))
from registration import DATA, UNIT_M, X0, H0
views=json.loads((DATA/"oblique.json").read_text("utf8"))
head=json.loads((DATA/"front-camera.json").read_text("utf8"))
def solve(side,h,points):
    front=side=='front'
    sign=1 if side=='right' else -1
    w=head['size'][0] if front else 900
    xyz=np.array([[x-X0,-sign*d,H0-y] for _,x,y,d,*_ in points])*UNIT_M
    uv=np.array([v[4:6] for v in points])
    fit=np.array([p[-1] for p in points],bool)
    origin=np.array([.68,0,.26])
    base=np.array([[sign,0,0],[0,0,-1],[0,sign,0]])
    if front:
        # Front image has positive horizontal coordinates towards rider left.
        origin=np.array([1.43,0,.48])
        base=np.array([[0,1,0],[0,0,-1],[-1,0,0]])
    def camera(params):
        rot=Rotation.from_rotvec(params[:3]).as_matrix()@base
        trans=params[3:6]-rot@origin
        return rot,trans,front_focal if front else params[-1]
    def estimate(params):
        R,t,f=camera(params)
        q=xyz@R.T+t
        return q[:,:2]*f/q[:,2:]+[w*.5,h*.5]
    def error(params):
        return (estimate(params)-uv)[fit].flatten()
    lo=[-.8,-.8,-.3,-.4,-.4,1.35,530]
    hi=[.8,.8,.3,.4,.4,15,6000]
    initial=[0,0,0,0,0,3.5,1235]
    if front:
        # The frontal features lie at very similar depths. A free focal
        # length absorbs silhouette errors into an implausibly wide lens.
        optics=head['optics']
        front_focal=optics['exifFocalMm']*h/optics['sensorHeightMm']
        lo=[-.45,-.08,-.07,-.1,-.18,1.05]
        hi=[.45,.08,.07,.1,.18,8]
        initial=[.08,0,0,0,0,1.45]
    res=least_squares(error,initial,bounds=(lo,hi),loss='soft_l1',f_scale=5)
    R,t,f=camera(res.x)
    projected=estimate(res.x)
    delta=np.linalg.norm(projected-uv,axis=1)
    print(side,'fit median',round(np.median(delta[fit]),2),'held-out median',round(np.median(delta[~fit]),2),'px')
    return {'size':[w,h],'rotation':R.tolist(),'translation':t.tolist(),'focal_px':f,
      'samples':[dict(name=v[0],fit=bool(v[-1]),image=v[4:6],model=q.round(2).tolist(),distance_px=round(d,2)) for v,q,d in zip(points,projected,delta)]}
if __name__=='__main__':
    out=root/'render/photo-cameras.json'
    out.parent.mkdir(exist_ok=True)
    cameras={k:solve(k,*v) for k,v in views.items()}
    cameras['front']=solve('front',head['size'][1],head['points'])
    out.write_text(json.dumps(cameras,indent=2))
