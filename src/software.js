// Orthographic CPU rasterizer for browsers with WebGL disabled.
import { Matrix4 } from 'three'
export function software(canvas,objects,cam){
 const ctx=canvas.getContext('2d')
 const mat=new Matrix4()
 let z,img
 return (w,h)=>{
  const scale=Math.min(1,1280/w)
  w=Math.round(w*scale);h=Math.round(h*scale)
  if(!img||canvas.width!==w||canvas.height!==h){
   canvas.width=w;canvas.height=h;img=ctx.createImageData(w,h);z=new Float32Array(w*h)
  }
  z.fill(-1e8);const data=img.data;data.fill(0)
  for(const o of objects){
   if(!o.mesh.visible)continue
   mat.multiplyMatrices(cam.matrixWorldInverse,o.mesh.matrixWorld)
   const q=mat.elements,p=o.geo.attributes.position.array,col=o.geo.attributes.color.array
   const m=w/(cam.right-cam.left)
   const a=o.proj??=new Float32Array(p.length)
   for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],zz=p[i+2]
    a[i]=(x*q[0]+y*q[4]+zz*q[8]+q[12])*m+w/2
    a[i+1]=h/2-(x*q[1]+y*q[5]+zz*q[9]+q[13])*m
    a[i+2]=(x*q[2]+y*q[6]+zz*q[10]+q[14])*m
   }
   for(let i=0;i<a.length;i+=9){
    const x=a[i],y=a[i+1],u=a[i+3]-x,v=a[i+4]-y,r=a[i+6]-x,s=a[i+7]-y,den=u*s-v*r
    if(Math.abs(den)<.0001)continue
    const L=Math.max(0,Math.ceil(x+Math.min(0,u,r))),R=Math.min(w-1,Math.floor(x+Math.max(0,u,r))),T=Math.max(0,Math.ceil(y+Math.min(0,v,s))),B=Math.min(h-1,Math.floor(y+Math.max(0,v,s)))
    if(L>R||T>B)continue
    const z0=a[i+2],z1=a[i+5]-z0,z2=a[i+8]-z0,nx=v*z2-s*z1,ny=r*z1-u*z2,inv=Math.sign(den)/Math.hypot(nx,ny,den),X=nx*inv,Y=ny*inv,Z=den*inv
    const k=(.5+.59*Math.max(0,-.32*X-.6*Y+.73*Z))*(o.ghost?.5:1),shine=33*Math.pow(Math.max(0,-.2*X-.32*Y+.925*Z),24),blend=o.chosen*.6
    const cr=(col[i]*(1-blend)+255*blend)*k+shine,cg=(col[i+1]*(1-blend)+62*blend)*k+shine,cb=(col[i+2]*(1-blend)+29*blend)*k+shine
    for(let yy=T;yy<=B;yy++)for(let xx=L;xx<=R;xx++){
      const A=((xx-x)*s-(yy-y)*r)/den,D=((yy-y)*u-(xx-x)*v)/den
      if(A<-.0001||D<-.0001||A+D>1.0001)continue
      const pos=yy*w+xx,val=z0+A*z1+D*z2;if(z[pos]>val)continue
      z[pos]=val;const j=4*pos;data[j]=cr;data[j+1]=cg;data[j+2]=cb;data[j+3]=255
    }
   }
  }
  ctx.putImageData(img,0,0)
 }
}
