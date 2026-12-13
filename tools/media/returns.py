"""Estimated return sections from the loose RH panel. No new fixing holes.

Station guides use the registered profile, and inboard rise varies along
each section. The rail faces are closed by their bases, not flat stripes.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator
from registration import UNIT_M

# Each station is (profile x, image h, rise in profile units).
# The rear yoke, vent rim, forward cheek and lower kick follow the
# broad structures in RH donor photographs 005/008/010/014/015.
GUIDES = {
    'backing': [
        [(851,258,1.2),(922,266,4),(989,278,8),(1049,285,18),(1115,294,2)],
        # A shallow rib along the infill channel, with no assumed bosses.
        [(1115,294,2),(1077,328,7),(1043,354,6),(1012,379,3),(990,397,2.5),(961,425,2.5),(928,480,1.4)],
        [(1011,302,3),(983,322,9),(963,350,9),(955,379,5),(928,441,3)],
        [(1007,305,3),(1042,310,7),(1081,318,2)],
        [(964,351,2),(982,361,5),(1004,367,6),(1029,362,2)],
    ],
    'duct': [
        [(684,340,2),(720,333,5),(746,324,6),(759,327,5),(783,315,8),(849,290,8),(895,287,5),(967,295,2)],
        [(686,342,2),(706,345,4),(746,331,5),(764,328,6),(835,301,7),(852,291,5)],
        [(843,261,1.5),(861,275,5),(875,283,5),(911,286,7),(980,294,5),(966,304,2)],
        [(687,351,1.4),(733,384,4),(804,420,8),(862,451,12),(883,480,3)]
    ],
    'rib': [[(751,339,3),(795,337,4),(833,350,6),(868,355,2)]],
}

def returns(name, surface, master):
    # Tapered web with a fillet at the foot and a rounded crest.
    section=np.array([[-2.1,0],[-1.8,.06],[-1.15,.14],[-.88,.26],
                      [-.78,.92],[-.53,.99],[0,1],[.53,.99],[.78,.92],
                      [.88,.26],[1.15,.14],[1.8,.06],[2.1,0]])
    for guide in GUIDES.get(name, []):
        raw=np.array(guide,float)
        distance=np.r_[0,np.cumsum(np.linalg.norm(np.diff(raw[:,:2],axis=0),axis=1))]
        profile=PchipInterpolator(distance,raw,axis=0)
        t=np.linspace(0,distance[-1],max(16,int(distance[-1]/(1.4 if master else 3.5))))
        centers=profile(t)
        tangent=np.gradient(centers[:,:2],axis=0)
        cross=tangent[:,::-1]*[-1,1]
        cross/=np.linalg.norm(cross,axis=1,keepdims=True)
        verts=[]
        for (x,h,rise),axis in zip(centers,cross):
            for u,v in section:
                base=surface(name,*(np.array([x,h])+u*axis))
                base[2]-=UNIT_M*(1.1+v*rise)
                verts.append(base)
        stride=len(section)
        index=[]
        for row in range(len(t)-1):
            start=row*stride
            for j in range(stride):
                a=start+j
                b=start+(j+1)%stride
                index.extend(((a,b,b+stride),(a,b+stride,a+stride)))
        for j in range(1,stride-1):
            end=(len(t)-1)*stride
            index.extend(((0,j+1,j),(end,end+j,end+j+1)))
        yield np.array(verts),np.array(index,dtype=int)
