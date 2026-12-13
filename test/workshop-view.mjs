import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import * as T from 'three'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const out=path.join(root,'.local/qa/workshop-view')
await mkdir(out,{recursive:true})
const bundle=path.join(out,'workshop-view.mjs')
await build({entryPoints:[path.join(root,'src/workshop-view.ts')],outfile:bundle,bundle:true,format:'esm',platform:'node',external:['three']})
const {workshopView}=await import(pathToFileURL(bundle).href+'?v='+Date.now())
const hookModule=path.join(out,'hook-backdrop.mjs')
await build({entryPoints:[path.join(root,'src/hook-backdrop.ts')],outfile:hookModule,bundle:true,format:'esm',platform:'node'})
const {hookBackdrop}=await import(pathToFileURL(hookModule).href+'?v='+Date.now())
const overview=path.join(out,'overview.mjs')
await build({entryPoints:[path.join(root,'src/overview.ts')],outfile:overview,bundle:true,format:'esm',platform:'node',external:['three']})
const {overviewBatches}=await import(pathToFileURL(overview).href+'?v='+Date.now())

function cameraAt(position=new T.Vector3(0,0,10),target=new T.Vector3()){
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,100)
 camera.position.copy(position);camera.up.set(0,1,0);camera.lookAt(target)
 camera.updateProjectionMatrix();camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
 return camera
}
function denseBox(width=.4,height=.4,depth=.4){return new T.BoxGeometry(width,height,depth,3,3,12)}
function testRenderer({throwAfter=false}={}){
 return {seen:null,render(scene,camera){
  scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  scene.onBeforeRender?.(this,scene,camera,null,null)
  this.seen=[];scene.traverse(o=>this.seen.push({object:o,visible:o.visible}))
  if(throwAfter)throw new Error('sentinel renderer failure')
 }}
}
function addMesh(scene,geometry,position=new T.Vector3(),quaternion=new T.Quaternion(),scale=new T.Vector3(1,1,1)){
 const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial())
 mesh.position.copy(position);mesh.quaternion.copy(quaternion);mesh.scale.copy(scale);scene.add(mesh)
 return mesh
}
function render(scene,camera){const renderer=testRenderer();workshopView(scene,camera)(renderer);return renderer}
function cameraRight(camera){return new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0).normalize()}
class CaptureRenderer{
 draws=[]
 renderBufferDirect(_camera,_scene,geometry,material,_object,_group){
  this.draws.push({geometry,material,side:material.side})
 }
 render(scene,camera){
  scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  scene.onBeforeRender?.(this,scene,camera,null,null)
  scene.traverseVisible(object=>{
   if(!(object instanceof T.Mesh))return
   const geometry=object.geometry,material=object.material
   material.onBeforeRender?.(this,scene,camera,geometry,object,null)
   if(material.transparent&&material.side===T.DoubleSide&&!material.forceSinglePass){
    material.side=T.BackSide;this.renderBufferDirect(camera,scene,geometry,material,object,null)
    material.side=T.FrontSide;this.renderBufferDirect(camera,scene,geometry,material,object,null)
    material.side=T.DoubleSide
   }else this.renderBufferDirect(camera,scene,geometry,material,object,null)
  })
 }
}

// Orthographic view aligned to a rotated camera: long depth inflates the
// sphere, but the projected half-axis test still rejects a panel off-screen.
{
 const scene=new T.Scene(),camera=cameraAt(new T.Vector3(10,0,10)),right=cameraRight(camera)
 const mesh=addMesh(scene,denseBox(.4,.4,6),right.clone().multiplyScalar(1.5),camera.quaternion)
 const renderer=render(scene,camera)
 assert.equal(renderer.seen.find(x=>x.object===mesh)?.visible,false,'rotated orthographic camera must cull by screen axes')
 assert.equal(mesh.visible,true,'culled mesh visibility must be restored after render')
}

// Rotated and negatively scaled geometry uses absolute projected half axes.
{
 const scene=new T.Scene(),camera=cameraAt(new T.Vector3(10,0,10)),right=cameraRight(camera)
 const rotation=camera.quaternion.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),Math.PI/4))
 const mesh=addMesh(scene,denseBox(.4,.4,5),right.clone().multiplyScalar(1.48),rotation,new T.Vector3(-1,1,1))
 const renderer=render(scene,camera)
 assert.equal(renderer.seen.find(x=>x.object===mesh)?.visible,false,'rotated negative-scale mesh outside viewport should be hidden')
}

// An object touching the viewport remains visible; parent groups are never hidden.
{
 const scene=new T.Scene(),camera=cameraAt(),right=cameraRight(camera)
 const group=new T.Group();group.position.copy(right.clone().multiplyScalar(1.15));scene.add(group)
 const child=addMesh(group,denseBox(.4,.4,.4))
 const renderer=render(scene,camera)
 assert.equal(renderer.seen.find(x=>x.object===group)?.visible,true,'group parent must remain visible')
 assert.equal(renderer.seen.find(x=>x.object===child)?.visible,true,'geometry overlapping viewport edge must remain visible')
}

// Position-attribute version changes must invalidate cached local bounds.
{
 const scene=new T.Scene(),camera=cameraAt(),geometry=denseBox(),position=geometry.getAttribute('position')
 const mesh=addMesh(scene,geometry)
 render(scene,camera)
 for(let i=0;i<position.count;i++)position.setX(i,position.getX(i)+5)
 position.needsUpdate=true
 assert.equal(render(scene,camera).seen.find(x=>x.object===mesh)?.visible,false,'updated position bounds must be recached')
 for(let i=0;i<position.count;i++)position.setX(i,position.getX(i)-5)
 position.needsUpdate=true
 assert.equal(render(scene,camera).seen.find(x=>x.object===mesh)?.visible,true,'mesh must reappear after geometry moves back into view')
}

// Deforming morph targets are excluded from static-bounds culling.
{
 const scene=new T.Scene(),camera=cameraAt(),geometry=denseBox()
 const target=geometry.getAttribute('position').clone()
 for(let i=0;i<target.count;i++)target.setX(i,target.getX(i)+8)
 geometry.morphAttributes.position=[target]
 const mesh=addMesh(scene,geometry,new T.Vector3(5,0,0));mesh.updateMorphTargets()
 assert.ok(mesh.morphTargetInfluences)
 assert.equal(render(scene,camera).seen.find(x=>x.object===mesh)?.visible,true,'morphable mesh must not be culled from static bounds')
}

// The wrapper restores scene hooks and visibility even if render throws.
{
 const scene=new T.Scene(),camera=cameraAt(),mesh=addMesh(scene,denseBox(),new T.Vector3(5,0,0))
 const prior=()=>{}
 scene.onBeforeRender=prior
 const renderer=testRenderer({throwAfter:true}),wrapped=workshopView(scene,camera)
 assert.throws(()=>wrapped(renderer),/sentinel renderer failure/)
 assert.equal(scene.onBeforeRender,prior,'original scene callback must be restored after renderer error')
 assert.equal(mesh.visible,true,'temporarily hidden meshes must be restored after renderer error')
}

// The assembled scene and the repair scene share meshes. A merged copy
// must never replace a hidden, moving, deformed or highlighted source.
{
 const scene=new T.Scene(),camera=cameraAt(),submit=workshopView(scene,camera)
 const parts=Array.from({length:3},(_,i)=>{
  const parent=new T.Group(),mesh=new T.Mesh(denseBox(),new T.MeshStandardMaterial())
  mesh.userData.pid='test-'+i
  parent.position.x=(i-1)*.5
  parent.add(mesh);scene.add(parent)
  return mesh
 })
 const fixing=new T.Mesh(denseBox(),new T.MeshStandardMaterial())
 fixing.userData.pid='fixing'
 scene.add(fixing)
 scene.updateMatrixWorld()
 const batches=overviewBatches(scene,new Set(['fixing']))
 const group=scene.children.at(-1)
 assert.equal(group.children.length,1)
 const combined=group.children[0],target=parts[0]
 function expectBatch(expected){
  let visible
  submit({render(s,cam){
   s.updateMatrixWorld();cam.updateMatrixWorld()
   s.onBeforeRender(this,s,cam,null,null)
   visible=[]
   s.traverseVisible(o=>{if(o.isMesh)visible.push(o)})
  }},batches)
  assert.equal(visible.includes(combined),expected)
  assert.equal(visible.includes(parts[1]),!expected)
  assert.ok(visible.includes(fixing),'the animated fixing must render separately')
  assert.ok(parts.every(o=>o.visible),'original objects available for picking')
  assert.equal(group.visible,false)
 }
 expectBatch(true)
 fixing.material.emissive.setHex(0x110000)
 fixing.position.y=.2
 expectBatch(true)
 target.parent.position.y=.2;expectBatch(false)
 target.parent.position.y=0;expectBatch(true)
 target.parent.visible=false;expectBatch(false)
 assert.equal(target.parent.visible,false)
 target.parent.visible=true
 target.material.emissive.setHex(0x110000);expectBatch(false)
 target.material.emissive.setHex(0);expectBatch(true)
 target.material.transparent=true;expectBatch(false)
 target.material.transparent=false
 target.material.clippingPlanes=[new T.Plane()];expectBatch(false)
 target.material.clippingPlanes=null;expectBatch(true)
 assert.throws(()=>submit(testRenderer({throwAfter:true}),batches),/sentinel renderer failure/)
 assert.ok(parts.every(o=>o.visible))
 target.geometry.attributes.position.needsUpdate=true;expectBatch(false)
 let disposed=false
 combined.geometry.addEventListener('dispose',()=>{disposed=true})
 batches.dispose()
 assert.ok(disposed&&!scene.children.includes(group))
}
console.log('PASS workshop-view: orthographic culling, selective batches, pose changes, original pick targets, exception restoration and disposal')

// In the upper-joint close-up, transparent DoubleSide surfaces need a paired
// back/front draw. Exercise the real scene hook and material callbacks without
// constructing a WebGLRenderer, then verify temporary state and cache lifetime.
{
 const scene=new T.Scene(),camera=cameraAt()
 const material=new T.MeshStandardMaterial({transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false})
 material.color.setHex(0x667788)
 const mesh=new T.Mesh(denseBox(),material);scene.add(mesh)
 const excluded=[
  new T.MeshStandardMaterial({transparent:false,side:T.DoubleSide,depthWrite:false}),
  new T.MeshStandardMaterial({transparent:true,side:T.DoubleSide,depthWrite:true}),
  Object.assign(new T.MeshStandardMaterial({transparent:true,side:T.DoubleSide,depthWrite:false}),{forceSinglePass:true}),
  new T.MeshPhysicalMaterial({transparent:true,side:T.DoubleSide,depthWrite:false}),
 ].map((m,i)=>{const o=new T.Mesh(denseBox(),m);o.position.x=(i-1.5)*.16;scene.add(o);return o})
 const renderer={backSides:[],renderBufferDirect(_camera,_scene,_geometry,back){
  this.backMaterial=back;this.backSides.push(back.side)
 },render(s,camera){
  s.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  s.onBeforeRender?.(this,s,camera,null,null)
  assert.equal(mesh.material.side,T.FrontSide,'hook view must use a front-side material for the normal pass')
  assert.ok(excluded.every(o=>o.material.side===T.DoubleSide),'ineligible materials must remain untouched in the hook pass')
  const front=mesh.material
  front.onBeforeRender(this,s,camera,mesh.geometry,mesh,null)
  assert.deepEqual(this.backSides,[T.BackSide],'the paired back-side draw must precede the front-side draw')
  this.frontMaterial=front
 }}
 const wrapped=workshopView(scene,camera)
 wrapped(renderer,undefined,true)
 assert.equal(mesh.material,material,'hook render must restore the source material')
 assert.ok(excluded.every((o,i)=>o.material===scene.children[i+1].material),'excluded material identity must be preserved')
 const front=renderer.frontMaterial,back=renderer.backMaterial
 material.opacity=.31;material.color.setHex(0x996633);material.roughness=.22;material.needsUpdate=true
 const updateRenderer={render(s,camera){
  s.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  s.onBeforeRender?.(this,s,camera,null,null)
  assert.equal(mesh.material.opacity,.31,'opacity animation must update the paired material')
  assert.equal(mesh.material.color.getHex(),0x996633,'color animation must update the paired material')
  assert.equal(mesh.material.roughness,.22,'versioned material change must refresh the cached pair')
 }}
 wrapped(updateRenderer,undefined,true)
 assert.equal(mesh.material,material,'updated hook render must restore the source material')
 let frontDisposed=false,backDisposed=false
 front.addEventListener('dispose',()=>frontDisposed=true);back.addEventListener('dispose',()=>backDisposed=true)
 assert.throws(()=>wrapped({render(s,camera){
  s.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  s.onBeforeRender?.(this,s,camera,null,null)
  assert.notEqual(mesh.material,material,'hook material is active during render')
  throw new Error('sentinel workshop render failure')
 }},undefined,true),/sentinel workshop render failure/)
 assert.equal(mesh.material,material,'failed render must restore source material')
 material.dispose()
 assert.ok(frontDisposed&&backDisposed,'source disposal must dispose both cached hook variants')
}
// The optional both-side path pre-expands a small static indexed surface into
// reversed back-side indices followed by original front-side indices. It must
// submit once, restore the source after render, and retire cached copies when
// their source geometry changes or is disposed.
{
 function triangle(){
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3))
  geometry.setAttribute('color',new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1],3))
  geometry.setIndex([0,1,2])
  return geometry
 }
 const scene=new T.Scene(),camera=cameraAt(),source=triangle()
 const material=new T.MeshStandardMaterial({transparent:true,opacity:.55,side:T.DoubleSide,depthWrite:false})
 const mesh=new T.Mesh(source,material);mesh.userData.pid='cockpit';scene.add(mesh)
 const wrapped=workshopView(scene,camera,true),renderer=new CaptureRenderer()
 function renderBoth(){wrapped(renderer,undefined,true)}
 renderBoth()
 const expanded=renderer.draws[0]?.geometry
 assert.equal(renderer.draws.length,1,'expanded DoubleSide geometry must submit in one draw')
 assert.equal(renderer.draws[0].side,T.FrontSide,'expanded geometry uses front-side culling')
 assert.notEqual(expanded,source,'eligible mesh must temporarily use the expanded geometry')
 assert.deepEqual(Array.from(expanded.index.array),[3,5,4,0,1,2],
  'back-side reversed triangle indices must precede the original front-side indices')
 assert.equal(expanded.getAttribute('position').count,6,'both oriented surfaces must be present')
 const expectedNormals=[0,0,1,0,0,1,0,0,1,0,0,-1,0,0,-1,0,0,-1]
 assert.ok(Array.from(expanded.getAttribute('normal').array).every((value,i)=>Math.abs(value-expectedNormals[i])<1e-6),
  'the duplicated back-side vertices must have reversed normals')
 assert.deepEqual(Array.from(expanded.getAttribute('color').array),[1,0,0,0,1,0,0,0,1,1,0,0,0,1,0,0,0,1],
  'optional vertex colours must be duplicated without alteration')
 assert.equal(mesh.geometry,source,'expanded geometry must be restored after render')
 assert.equal(mesh.material,material,'source material must be restored after render')

 let retired=false
 expanded.addEventListener('dispose',()=>{retired=true})
 source.getAttribute('position').setX(0,.125)
 source.getAttribute('position').needsUpdate=true
 renderer.draws=[];renderBoth()
 assert.notEqual(renderer.draws[0]?.geometry,expanded,'position.needsUpdate must retire the stale expanded geometry')
 assert.ok(retired,'stale expanded geometry must be disposed after a source position update')
 assert.equal(mesh.geometry,source,'updated source geometry must also be restored')

 // The invalidation frame can use the original pair of draws. Check
 // disposal on a real cached copy after the source is stable again.
 renderer.draws=[];renderBoth()
 const refreshed=renderer.draws[0].geometry
 assert.notEqual(refreshed,source)
 assert.equal(refreshed.getAttribute('position').getX(3),.125)
 let sourceRetired=false
 refreshed.addEventListener('dispose',()=>{sourceRetired=true})
 source.dispose()
 assert.ok(sourceRetired,'disposing the original geometry must dispose its expanded cached geometry')
}

// Unsupported geometry/material state must retain the established paired
// DoubleSide path rather than dropping attributes or drawing past drawRange.
{
 const cases=[
  ['finite drawRange',g=>g.setDrawRange(0,3),()=>{}],
  ['morph target',g=>{g.morphAttributes.position=[g.getAttribute('position').clone()]},mesh=>mesh.updateMorphTargets()],
  ['mapped material',()=>{},(mesh)=>{mesh.material.map=new T.Texture()}],
 ]
 for(const [label,geometryChange,meshChange] of cases){
  const scene=new T.Scene(),camera=cameraAt(),geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3))
  geometry.setIndex([0,1,2]);geometryChange(geometry)
  const material=new T.MeshStandardMaterial({transparent:true,side:T.DoubleSide,depthWrite:false})
  const mesh=new T.Mesh(geometry,material);mesh.userData.pid='cockpit';meshChange(mesh);scene.add(mesh)
  const renderer=new CaptureRenderer()
  workshopView(scene,camera,true)(renderer,undefined,true)
  assert.equal(mesh.geometry,geometry,`${label}: unsupported geometry must use the source geometry`)
  assert.equal(mesh.material,material,`${label}: unsupported material must use the source material`)
  assert.deepEqual(renderer.draws.map(d=>d.side),[T.BackSide,T.FrontSide],
   `${label}: unsupported input must retain the paired back/front draw path`)
 }
}

// The ordinary, non-hook path must never replace material identity.
{
 const scene=new T.Scene(),camera=cameraAt(),material=new T.MeshStandardMaterial({transparent:true,side:T.DoubleSide,depthWrite:false})
 const mesh=new T.Mesh(denseBox(),material);scene.add(mesh)
 const renderer={render(s,camera){
  s.updateMatrixWorld(true);camera.updateMatrixWorld(true);camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  s.onBeforeRender?.(this,s,camera,null,null)
  assert.equal(mesh.material,material,'ordinary workshop draw must preserve material identity')
 }}
 workshopView(scene,camera)(renderer,undefined,false)
}
console.log('PASS workshop-view: hook material pairing, uniform refresh, exception restoration, and disposal')

// The automatic hook cutaway hides cockpit/far-side clutter only while its
// guided draw runs. Preserve the target side's hooks, bridge, wiring and
// retained context, and restore even meshes that were initially invisible.
{
 const makePiece=(id,group,side)=>{
  const mesh=new T.Group();mesh.userData={pid:id,group}
  if(side)mesh.userData.side=side
  return {id,group,mesh,home:new T.Vector3()}
 }
 const pieces=[
  makePiece('cockpit','frame'),makePiece('screenC','screen'),
  makePiece('hooksR','side'),makePiece('hooksL','side'),
  makePiece('slotBridgeR','nose'),makePiece('slotBridgeL','nose'),
  makePiece('harnessR','side'),makePiece('harnessL','side'),
  makePiece('loomR','frame'),makePiece('loomL','frame'),
  makePiece('upperR','side'),makePiece('upperL','side'),
  makePiece('noseWingR','nose'),makePiece('noseWingL','nose'),
  makePiece('blinkerR','indicator'),makePiece('blinkerL','indicator'),
  makePiece('receiverR','frame'),makePiece('receiverL','frame'),
  makePiece('studR','side'),makePiece('studL','side'),
  makePiece('panel-coupler-r','connector','R'),makePiece('panel-coupler-l','connector','L'),
  makePiece('regL','side'),makePiece('regulatorBracketL','side'),
  makePiece('three-R-0','fastener','R'),makePiece('well-three-R-0','hole','R'),
  makePiece('frame','frame'),makePiece('tank','frame'),makePiece('engine','frame'),
 ]
 pieces.find(p=>p.id==='noseWingL').mesh.visible=false
 pieces.find(p=>p.id==='engine').mesh.visible=false
 const initial=new Map(pieces.map(p=>[p.id,p.mesh.visible]))
 const filter=hookBackdrop(pieces)
 const shown={
  R:new Set(['frame','tank','hooksR','slotBridgeR','harnessR','loomR','upperR','noseWingR',
    'blinkerR','receiverR','studR','panel-coupler-r','three-R-0','well-three-R-0']),
  L:new Set(['frame','tank','hooksL','slotBridgeL','harnessL','loomL','upperL',
    'blinkerL','receiverL','studL','panel-coupler-l','regL','regulatorBracketL']),
 }
 for(const side of ['R','L']){
  let called=false
  filter(side,()=>{
   called=true
   for(const p of pieces){
    const expected=shown[side].has(p.id)
    assert.equal(p.mesh.visible,expected,`${side} hook draw visibility: ${p.id}/${p.group}`)
   }
  })
  assert.ok(called)
  for(const p of pieces)assert.equal(p.mesh.visible,initial.get(p.id),`${side} normal return restores ${p.id}`)
 }
 assert.throws(()=>filter('R',()=>{
  for(const p of pieces)assert.equal(p.mesh.visible,shown.R.has(p.id))
  throw new Error('sentinel hook backdrop failure')
 }),/sentinel hook backdrop failure/)
 for(const p of pieces)assert.equal(p.mesh.visible,initial.get(p.id),`exception return restores ${p.id}`)
}
console.log('PASS workshop-view: hook backdrop filters far-side clutter and restores all original visibility')
