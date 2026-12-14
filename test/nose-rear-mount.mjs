import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { createRequire } from 'node:module'

const repo=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(path.join(repo,'package.json'))
const T=require('three')
const vehicle=JSON.parse(await fs.readFile(path.join(repo,'vehicles/daytona-675r-2014/vehicle.json'),'utf8'))
const scale=vehicle.wheelbase/(vehicle.registration.front[0]-vehicle.registration.rear[0])
const [rearX,rearH]=vehicle.registration.rear
const pos=(x,h,d)=>new T.Vector3((x-rearX)*scale,(rearH-h)*scale,d*scale)
const loadTs=async file=>{
 const result=await build({entryPoints:[path.join(repo,file)],bundle:true,platform:'node',format:'esm',write:false})
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
}
const {mask}=await loadTs('src/mask.ts')
const {noseRearMount}=await loadTs('src/nose-rear-mount.ts')
const source=await fs.readFile(path.join(repo,'src/exterior.ts'),'utf8')
assert.match(source,/\[896\.972,\s*249\.314,\s*145\.25\s*\*\s*sign\]/,'estimated rear screw anchor must stay on the traced nose-wing seam')

function closestPointTriangle(p,tri){
 const[a,b,c]=tri,ab=b.clone().sub(a),ac=c.clone().sub(a),ap=p.clone().sub(a),d1=ab.dot(ap),d2=ac.dot(ap)
 if(d1<=0&&d2<=0)return a.clone()
 const bp=p.clone().sub(b),d3=ab.dot(bp),d4=ac.dot(bp);if(d3>=0&&d4<=d3)return b.clone()
 const vc=d1*d4-d3*d2;if(vc<=0&&d1>=0&&d3<=0)return a.clone().addScaledVector(ab,d1/(d1-d3))
 const cp=p.clone().sub(c),d5=ab.dot(cp),d6=ac.dot(cp);if(d6>=0&&d5<=d6)return c.clone()
 const vb=d5*d2-d1*d6;if(vb<=0&&d2>=0&&d6<=0)return a.clone().addScaledVector(ac,d2/(d2-d6))
 const va=d3*d6-d5*d4;if(va<=0&&(d4-d3)>=0&&(d5-d6)>=0)return b.clone().addScaledVector(c.clone().sub(b),(d4-d3)/((d4-d3)+(d5-d6)))
 const den=1/(va+vb+vc),v=vb*den,w=vc*den;return a.clone().addScaledVector(ab,v).addScaledVector(ac,w)
}
function pointMeshDistance(point,root){
 root.updateMatrixWorld(true)
 let best=Infinity
 root.traverse(o=>{
  if(!o.isMesh)return
  const p=o.geometry.attributes.position,idx=o.geometry.index,count=idx?idx.count:p.count
  for(let i=0;i<count;i+=3){
   const tri=[]
   for(let j=0;j<3;j++)tri.push(new T.Vector3().fromBufferAttribute(p,idx?idx.getX(i+j):i+j).applyMatrix4(o.matrixWorld))
   best=Math.min(best,point.distanceTo(closestPointTriangle(point,tri)))
  }
 })
 return best
}
function groupAxis(root,name,sign){
 const q=root.getObjectByName(name);assert.ok(q,'missing '+name)
 q.material.side=T.DoubleSide
 return q
}

function shellRay(root,x,y,sign){
 const target=root.getObjectByName('nose side seam')
 assert.ok(target,'nose-wing seam mesh missing from current mask')
 for(const m of Array.isArray(target.material)?target.material:[target.material])m.side=T.DoubleSide
 const origin=new T.Vector3(x,y,-sign*1000),ray=new T.Raycaster(origin,new T.Vector3(0,0,sign),0,2000)
 return ray.intersectObject(target,true)[0]?.point??null
}

// Triangulated current front shell. The fastener center is a through-hole,
// so test the bore and its surrounding bearing land rather than requiring
// shell triangles at the axis.
for(const [side,sign] of [['R',1],['L',-1]]){
 const anchor=pos(896.972,249.314,145.25*sign)
 const shell=mask(sign);shell.updateMatrixWorld(true)
 assert.equal(shellRay(shell,anchor.x,anchor.y,sign),null,`${side}: nose shell is still filled through the estimated screw bore`)
 for(let i=0;i<20;i++){
  const a=i*Math.PI/10,r=4.15
  const hit=shellRay(shell,anchor.x+r*Math.cos(a),anchor.y+r*Math.sin(a),sign)
  assert.ok(hit,`${side}: no shell bearing land outside the screw bore at angle ${i}`)
 }

 const parts=noseRearMount(pos,sign,shell)
 assert.ok(parts.fairing.isGroup&&parts.frame.isGroup)
 assert.equal(parts.fairing.name,`nose-rear-cowl-ear-estimate-${side}`)
 assert.equal(parts.frame.name,`nose-rear-frame-receiver-estimate-${side}`)
 parts.fairing.updateMatrixWorld(true);parts.frame.updateMatrixWorld(true)

 const ear=groupAxis(parts.fairing,'cowl-backing-ear-estimate',sign)
 const receiver=groupAxis(parts.frame,'open-frame-receiver-estimate',sign)
 const normal=new T.Vector3(0,0,sign)
 const receiverOrigin=receiver.localToWorld(new T.Vector3(0,0,0))
 assert.ok(Math.abs(ear.position.x)<.03&&Math.abs(ear.position.y)<.03,
   `${side}: cowl ear geometry must remain in the noseWing coordinate frame`)
 assert.ok(Math.abs(receiverOrigin.x-anchor.x)<.03&&Math.abs(receiverOrigin.y-anchor.y)<.03,
   `${side}: receiver axis differs from anchor in X/Y`)
 const localZ=new T.Vector3(0,0,1)
 const earAxis=new T.Vector3(0,0,sign)
 const receiverAxis=localZ.clone().applyQuaternion(receiver.getWorldQuaternion(new T.Quaternion())).normalize()
 assert.ok(earAxis.dot(normal)>.999,`${side}: ear axis is not outward`)
 assert.ok(receiverAxis.dot(normal)>.999,`${side}: receiver axis is not outward`)
 const profileToMm=1375/845
 const receiverOut=receiverOrigin.clone().addScaledVector(receiverAxis,(139.5-136)*profileToMm)
 const earInner=pos(896.972,249.314,139.5*sign)
 assert.ok(receiverOut.distanceTo(earInner)<.08,`${side}: installed receiver and ear faces have a model gap`)

 // The axial path through the two schematic rings stays open. The current
 // one-face shell itself has no modeled drilled bore; that remains an asset
 // limitation and this test does not claim to validate a physical hole.
 const ray=new T.Raycaster(anchor.clone().addScaledVector(normal,14),normal.clone().negate(),0,32)
 assert.equal(ray.intersectObject(parts.fairing,true).length,0,`${side}: cowl ear blocks its axial path`)
 assert.equal(ray.intersectObject(parts.frame,true).length,0,`${side}: frame support blocks its axial path`)

 // The backing ring is hidden inside the curved white seam. Ignore its open
 // bore and compare the actual ring vertices against the triangulated skin.
 let maxOutboard=0,missingSurface=0,minRadial=Infinity
 const earPoints=ear.geometry.attributes.position
 for(let i=0;i<earPoints.count;i++){
  const v=new T.Vector3().fromBufferAttribute(earPoints,i).applyMatrix4(ear.matrixWorld)
  const radial=Math.hypot(v.x-anchor.x,v.y-anchor.y)
  minRadial=Math.min(minRadial,radial)
  if(radial<3.45)continue
  const surface=shellRay(shell,v.x,v.y,sign)
  if(!surface){missingSurface++;continue}
  maxOutboard=Math.max(maxOutboard,sign*(v.z-surface.z))
 }
 assert.ok(minRadial>3.2,`${side}: backing ring geometry intrudes into the screw bore`)
 assert.equal(missingSurface,0,`${side}: backing ring extends beyond the white shell footprint (${missingSurface} vertices)`)
 assert.ok(maxOutboard<.02,`${side}: backing ring protrudes through the white seam by ${maxOutboard.toFixed(2)} mm`)
 console.log(`${side}: shell bore open; ring vertices ${earPoints.count}, missing seam hits ${missingSurface}, max outward offset ${maxOutboard.toFixed(3)} mm`)

 const foot=parts.frame.getObjectByName('frame-spar-contact-foot-estimate')
 const footNormal=new T.Vector3(.101,-.422,.901*sign).normalize()
 const footInside=foot.position.clone().addScaledVector(footNormal,-1.25)
 const expectedFoot=pos(894.28,237.679,93.604*sign)
 assert.ok(footInside.distanceTo(expectedFoot)<.05,`${side}: support foot no longer lands on sampled frame-spar face`)
 const brace=parts.frame.getObjectByName('angled-frame-support-estimate')
 assert.ok(brace&&brace.geometry.parameters.depth>30,`${side}: frame support no longer reaches the receiver`)
}

// Verify the sampled frame-side base point still lies on its original detail
// mesh. The bracket at that contact is a schematic addition, not factory CAD.
const detailPath=path.join(path.dirname(require.resolve('three')), '..','examples/jsm/loaders/GLTFLoader.js')
const {GLTFLoader}=await import(pathToFileURL(detailPath).href)
const detailBytes=await fs.readFile(path.join(repo,'public/cad/detail.glb'))
const gltf=await new GLTFLoader().register(()=>({name:'no-textures',loadTexture:()=>Promise.resolve(null)}))
  .parseAsync(detailBytes.buffer.slice(detailBytes.byteOffset,detailBytes.byteOffset+detailBytes.byteLength),'')
gltf.scene.scale.setScalar(1000);gltf.scene.updateMatrixWorld(true)
const spar=new T.Group()
const sparNodes=[]
gltf.scene.traverse(o=>{if(o.isMesh&&String(o.userData.name||o.name).startsWith('frameSpars_and_gussets_mesh_2'))sparNodes.push(o)})
assert.ok(sparNodes.length,'detail.glb has no sampled frame spar mesh')
for(const o of sparNodes){
 const clone=o.clone();clone.geometry=o.geometry;clone.matrix.copy(o.matrixWorld);clone.matrixAutoUpdate=false;spar.add(clone)
}
spar.updateMatrixWorld(true)
for(const sign of [1,-1]){
 const base=pos(894.28,237.679,93.604*sign)
 const gap=pointMeshDistance(base,spar)
 assert.ok(gap<.12,`frame-spar sampled base is ${gap.toFixed(3)} mm off detail mesh`)
}

console.log('PASS nose rear mount: two estimated anchors fit current shell, axial holes stay open in the schematic ear/receiver, cowl/receiver faces meet, and frame feet land on the sampled frame-spar surface; not OEM dimensional validation')
