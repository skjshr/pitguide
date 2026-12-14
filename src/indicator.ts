import {mountIndicatorLead} from './indicator-lead'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const paint=(color:number,roughness=.43,metalness=.24)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})

// T2701036 front projection, mirrored for T2701037. The ribbed neck
// and offset clamp follow the stem kit photo. No service dimensions.
export function indicator(s:number){
  const stalk=new T.Group()
  // Fit the rubber foot to the shell tangent sampled either side of
  // the opening. The boot profile and depth are estimates, in mm.
  const root=new RoundedBoxGeometry(43,23,10,6,4)
  root.applyMatrix4(new T.Matrix4().makeShear(0,-.11*s,0,.20*s,0,0))
  const boot=new T.Mesh(root,paint(0x191819,.57,.08))
  boot.name='indicator-base';boot.position.set(2,0,-9*s);stalk.add(boot)
  const stem=new T.Mesh(new T.CylinderGeometry(5.8,6.9,46,48),paint(0x1d1b1c,.5,.11))
  stem.name='indicator-stem'
  stem.rotation.x=s*Math.PI/2;stem.position.set(5,0,14*s);stalk.add(stem)
  const fixing=new T.Mesh(new T.CylinderGeometry(4.5,4.5,2,32),paint(0xa09c92,.22,.76))
  const head=new T.Group()
  head.name='indicator-fixing'
  head.position.set(-10,0,-2.4*s)
  fixing.rotation.x=s*Math.PI/2;head.add(fixing)
  const recess=new T.Mesh(new T.CylinderGeometry(2,2,1.5,6),paint(0x28272a))
  recess.rotation.x=s*Math.PI/2;recess.position.z=.8*s;head.add(recess)
  const shank=new T.Mesh(new T.CylinderGeometry(2,2,13,24),paint(0xa09c92,.3,.72))
  shank.name='indicator-shank';shank.visible=false
  shank.rotation.x=s*Math.PI/2;shank.position.z=-7.5*s;head.add(shank)
  stalk.add(head)
  mountIndicatorLead(stalk)
  for(const d of [-2,4,10,16,24,27]){
    const end=d===-2||d===24
    const band=new T.Mesh(new T.CylinderGeometry(9.1,9.1,end?6:d===27?2:3.1,40),paint(0x171618,.52,.09))
    band.name='indicator-rib'
    band.rotation.x=s*Math.PI/2;band.position.set(5,0,d*s);stalk.add(band)
  }

  // Layers along the bike's transverse axis. Each station stores
  // offset, seam depth, half-height, aft radius, lens rise and centre.
  const stations=[
    [25,31,1,1,1,0],[26,31,12,7,2,0],[27.5,31,18,13,5,0],
    [30,31,20,19,7,0],[34,31,20.3,23.5,8,0],[41,31,19.7,27,8,0],
    [50,31.5,18.5,29,8,0],[60,32,16.7,29,7.8,0],[70,33,14.3,27,7.7,0],
    [80,34,11.6,23,7.2,-.2],[89,35,8.5,17,6.3,-.6],[96,35,5.5,11,5,-1],
    [99,35,3.4,7,3.7,-1],[100,35,.1,.1,.1,-1],
  ]
  for(const layer of ['body','reflector','lens']){
    const glass=layer==='lens',inside=layer==='reflector'
    const p:number[]=[],faces:number[]=[],n=32
    for(const [i,[d,x,h,back,rise,y]] of stations.entries()){
      for(let j=0;j<=n;j++){
        const a=Math.PI*j/n, u=Math.sin(a),v=Math.cos(a)
        // A shallow faceted liner catches light behind the clear lens.
        const depth=inside?-back*(.42+.065*(j%2)):glass?rise:-back
        p.push(x+depth*Math.pow(u,.83),y+h*v*(inside?.93:1),s*(d+(glass?1:0)*u))
        if(i&&j){
          const k=i*(n+1)+j,l=k-n-1
          if((glass||inside)===(s>0))faces.push(l-1,k-1,k,l-1,k,l)
          else faces.push(l-1,k,k-1,l-1,l,k)
        }
      }
    }
    const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(p,3))
    geo.setIndex(faces);geo.computeVertexNormals()
    const material=inside?paint(0xd9d7ce,.17,.73):paint(glass?0xf3f3ef:0x181719,glass?.12:.46,glass?.21:.16)
    if(glass){material.transparent=true;material.opacity=.26;material.depthWrite=false}
    const lamp=new T.Mesh(geo,material)
    lamp.name='indicator-'+layer
    stalk.add(lamp)
  }
  const amber=new T.Mesh(new T.SphereGeometry(9,32,20),paint(0xe36d0b,.16,.25))
  amber.position.set(27,0,53*s);amber.name='indicator-amber'
  stalk.add(amber)
  const bezel=new T.Mesh(new T.TorusGeometry(12,1.7,12,48),paint(0xc6c6bf,.19,.83))
  bezel.name='indicator-bezel'
  bezel.rotation.y=Math.PI/2;bezel.position.set(31,0,53*s);stalk.add(bezel)
  return stalk
}
