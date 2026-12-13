"""Vented rotor modelling. Hole count, pitch and offsets are illustrative.
A true radial perforation is bounded by the same vertices as the disc faces.
"""
from math import cos,sin,tau

def drilled(mesh,x,y,inner,outer,t,material,lip,count,radius):
    # Join sectors at common edges, keeping a cylindrical through-hole
    # per sector. Drilling line oscillates across the swept area.
    unique={}
    def vertex(px,py,pz):
        k=tuple(round(c,8) for c in (px,py,pz))
        if k not in unique:
            unique[k]=len(mesh.vertices)
            mesh.vertices.append(k)
        return unique[k]
    for i in range(count):
        a=tau*i/count
        er=(cos(a),sin(a))
        center=inner+(outer-inner)*(.28+.22*(i%3))
        # Start at the inside leading corner, proceeding outwards and
        # around the edge, back to the inside and along the inner arc.
        outline=[]
        for j in range(4):
            for k in range(3):
                u=k/3
                v=[u,1,1-u,0][j]
                q=[0,u,1,1-u][j]
                r=inner+v*(outer-inner)
                angle=a+(q-.5)*tau/count
                outline.append((r*cos(angle),r*sin(angle)))
        rows=[]
        for side in (-1,1):
            rim=[];hole=[]
            for j,(ox,oz) in enumerate(outline):
                angle=a+tau*(j/12-.375)
                rim.append(vertex(x+ox,y+side*t/2,oz))
                hole.append(vertex(x+er[0]*center+radius*cos(angle),y+side*t/2,er[1]*center+radius*sin(angle)))
            rows.append((rim,hole))
            for j in range(12):
                k=(j+1)%12
                mesh._face((rim[j],rim[k],hole[k],hole[j]),material)
        (p,q),(r,s)=rows
        for j in range(12):
            k=(j+1)%12
            mesh._face((q[j],q[k],s[k],s[j]),lip)
            if j//3 in (1,3):
                mesh._face((p[j],p[k],r[k],r[j]),material)
