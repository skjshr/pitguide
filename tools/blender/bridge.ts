import * as THREE from 'three'
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js'
import {assemble} from '../../src/model'
import {pose,state,duration} from '../../src/motion'
import {side} from '../../src/catalog/side'

async function prepare(){
 const scene=new THREE.Scene()
 const model=await assemble(scene,false)
 // This export is the side-fairing master only. These live browser helpers
 // rebuild their BufferGeometry/userData routes during pose(); the bridge
 // records transforms and visibility, not per-frame vertex deformation.
 // Exclude them instead of exporting empty or stale hidden geometry.
 const omitPieces=new Set(['noseWireR','noseWireL'])
 for(const p of model.pieces){
  if(omitPieces.has(p.id))p.mesh.parent?.remove(p.mesh)
  if(p.id.startsWith('blinker')){
   for(const name of ['indicator-lead-wire','indicator-shank']){
    const helper=p.mesh.getObjectByName(name)
    if(helper){helper.parent?.remove(helper);if(helper instanceof THREE.Mesh)helper.geometry.dispose()}
   }
  }
 }
 for(let i=model.pieces.length-1;i>=0;i--)if(omitPieces.has(model.pieces[i].id))model.pieces.splice(i,1)
 const roots=new Map<string,THREE.Object3D>()
 const register=(id:string,o:THREE.Object3D)=>{
  o.name=id
  roots.set(id,o)
  let n=0
  o.traverse(child=>{
   if(child===o)return
   const key=child.name
   const moves=['lock','plug','pin'].includes(key)
   child.name=id+'.'+(moves?key:++n+'-'+key)
   if(moves)roots.set(child.name,child)
  })
 }
 for(const p of model.pieces)register(p.id,p.mesh)
 for(const [id,o] of model.tools)register('driver-'+id,o)
 const wrapper=new THREE.Group()
 wrapper.name='PITGUIDE-mm'
 wrapper.scale.setScalar(.001)
 wrapper.add(...scene.children.slice())
 scene.add(wrapper)
 const binary=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:false,trs:true}) as ArrayBuffer
 const record=()=>{
  const data={}
  for(const [id,o] of roots){
   data[id]=[...o.position.toArray(),...o.quaternion.toArray(),Number(o.visible)].map(v=>Math.round(v*1e6)/1e6)
  }
  return data
 }
 // The seat is a Mesh (not a group). Track the first two position morphs by
 // index so the browser and Blender stay in sync even if target names change.
 const seat=roots.get('seat') as THREE.Mesh|undefined
 const readMorphs=()=>{
  const values=seat?.morphTargetInfluences
  return values&&values.length>=2?{seat:[values[0],values[1]].map(v=>Math.round(v*1e6)/1e6)}:{}
 }
 const rest=record()
 const morphRest=readMorphs()
 const hasMorphs=Object.keys(morphRest).length>0
 // Restore names for scene-graph queries in pose().
 for(const [id,o] of roots)if(id.includes('.'))o.name=id.split('.').pop()!
 const data={stride:1,rest,phases:{},...(hasMorphs?{morphs:{rest:morphRest,phases:{}}}:{})}
 for(const phase of ['off','on'] as const){
  const timeline=[],morphTimeline=[]
  const steps=side[phase]
  let f=1,prev=rest,prevMorph=morphRest
  for(let i=0;i<steps.length;i++){
   const count=Math.round(duration(steps[i],phase)*30)
   const keys=[],morphKeys=[]
   // A rivet can spin through more than half a turn in three frames.
   // Evaluate each film frame, then omit only unchanged transforms.
   for(let n=0;n<count;n++){
    pose(model,state(steps,phase,i,n/(count-1)),'','')
    const now=record(),values={}
    for(const [name,v] of Object.entries(now))if(JSON.stringify(v)!==JSON.stringify(prev[name]))values[name]=v
    if(Object.keys(values).length)keys.push([n,values])
    prev=now
    if(hasMorphs){
     const nowMorph=readMorphs(),changed={}
     for(const [name,v] of Object.entries(nowMorph))if(JSON.stringify(v)!==JSON.stringify(prevMorph[name]))changed[name]=v
     if(Object.keys(changed).length)morphKeys.push([n,changed])
     prevMorph=nowMorph
    }
   }
   timeline.push({start:f,count,id:steps[i].id,title:steps[i].title,keys})
   if(hasMorphs)morphTimeline.push({start:f,count,id:steps[i].id,title:steps[i].title,keys:morphKeys})
   f+=count
  }
  data.phases[phase]=timeline
  if(hasMorphs)data.morphs.phases[phase]=morphTimeline
 }
 const b=new Uint8Array(binary)
 return {length:b.length,chunk:(offset:number)=>btoa(Array.from({length:16},(_,i)=>String.fromCharCode(...b.subarray(offset+i*32768,offset+(i+1)*32768))).join('')),data}
}
Object.assign(window,{prepare})
