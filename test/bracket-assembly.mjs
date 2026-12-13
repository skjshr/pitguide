import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// GPU-free integration test: build the real runtime model in a blank page on
// the preview origin so assemble() fetches the actual published GLBs/binaries.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const base = new URL(process.env.PITGUIDE_URL ?? 'http://127.0.0.1:8000/triumph/daytona-675r/2014/', 'http://127.0.0.1:8000/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'bracket assembly test requires a local preview origin')
assert.ok(base.pathname.endsWith('/'), 'PITGUIDE_URL must be a directory URL ending in /')

const source = `
import * as T from 'three'
import { assemble } from './src/model.ts'
import { pose, state } from './src/motion.ts'
import { guides } from './src/catalog/side.ts'

const matrixError=(a,b)=>Math.max(...a.elements.map((v,i)=>Math.abs(v-b.elements[i])))
const meshes=root=>{const out=[];root.traverse(o=>{if(o.isMesh&&o.geometry?.attributes?.position)out.push(o)});return out}
const worldBox=mesh=>{mesh.geometry.computeBoundingBox();return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)}
const uniqueHits=(mesh,origin,direction)=>{
  const ray=new T.Raycaster(origin,direction,0.02,Infinity)
  const hits=ray.intersectObject(mesh,false)
  const distances=[]
  for(const hit of hits)if(!distances.length||Math.abs(hit.distance-distances.at(-1))>.02)distances.push(hit.distance)
  return distances
}
function insideSolid(point,mesh,box){
  if(!box.containsPoint(point))return false
  const directions=[new T.Vector3(0,0,1),new T.Vector3(1,.371390676,.173205081),new T.Vector3(.217,.613,1)]
  let inside=0
  for(const direction of directions)if(uniqueHits(mesh,point,direction.normalize()).length%2===1)inside++
  return inside>=2
}
function samples(mesh,max=120){
  const p=mesh.geometry.attributes.position,step=Math.max(1,Math.ceil(p.count/max)),out=[]
  for(let i=0;i<p.count;i+=step)out.push(new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld))
  return out
}
function intrusions(aMeshes,bMeshes){
  const rows=[]
  for(const [sources,targets,sourceLabel] of [[aMeshes,bMeshes,'A-in-B'],[bMeshes,aMeshes,'B-in-A']]){
    for(const source of sources){
      const pts=samples(source)
      for(const target of targets){
        const box=worldBox(target)
        let count=0,first=null,points=[]
        if(!box.intersectsBox(worldBox(source)))continue
        for(const p of pts){if(!box.containsPoint(p)||!insideSolid(p,target,box))continue;count++;const xyz=p.toArray().map(x=>+x.toFixed(2));if(!first)first=xyz;if(points.length<30)points.push(xyz)}
        if(count)rows.push({direction:sourceLabel,source:source.userData.pid||source.name,sourceMesh:source.name,target:target.userData.pid||target.name,samples:count,first,points})
      }
    }
  }
  return rows
}
function outsideExposure(sourceMeshes,blockers){
  const rows=[],direction=new T.Vector3(0,0,1)
  for(const source of sourceMeshes){
    let count=0,first=null
    for(const p of samples(source,80)){
      const start=new T.Vector3(p.x,p.y,-5000),max=p.z+5000
      const ray=new T.Raycaster(start,direction,0,max)
      const shellHit=ray.intersectObjects(blockers,false)[0]
      const bracketHit=ray.intersectObjects(sourceMeshes,false)[0]
      if(bracketHit&&(!shellHit||bracketHit.distance<shellHit.distance-.5)){
        count++
        if(!first)first=p.toArray().map(x=>+x.toFixed(2))
      }
    }
    if(count)rows.push({source:source.userData.pid||source.name,mesh:source.name,exposedSamples:count,first})
  }
  return rows
}
export async function inspect(){
  const scene=new T.Scene()
  const model=await assemble(scene,true)
  const piece=id=>model.pieces.find(p=>p.id===id)
  const bracket=piece('regulatorBracketL'),regulator=piece('regL'),upper=piece('upperL')
  const lower=piece('lowerL'),belly=piece('bellyL'),indicator=piece('blinkerL')
  const harness=piece('harnessL'),loom=piece('loomL')
  if(!bracket||!regulator||!upper||!lower||!belly||!indicator||!harness||!loom)
    throw new Error('assembled left-side pieces missing: '+JSON.stringify(model.pieces.map(p=>p.id).filter(x=>/regulator|upperL|lowerL|bellyL|blinkerL|harnessL|loomL/.test(x))))
  if(bracket.group!==regulator.group||bracket.group!=='side')throw new Error('regulator bracket must be assembled in the same side group as the regulator')
  if(indicator.group!=='indicator')throw new Error('indicator should remain a separate animated piece')
  const bracketMeshes=meshes(bracket.mesh),shellMeshes=[...meshes(upper.mesh),...meshes(lower.mesh),...meshes(belly.mesh)]
  const harnessMeshes=[...meshes(harness.mesh),...meshes(loom.mesh)].filter(m=>/indicator|regulator|main-(910|948)/.test(m.name))
  if(bracketMeshes.length!==3)throw new Error('expected the three modeled bracket meshes')
  if(!shellMeshes.length||!harnessMeshes.length)throw new Error('actual fairing GLB or left loom meshes missing')

  const sideGuide=guides.find(g=>g.key==='side')
  const hookOff=sideGuide.off.findIndex(s=>s.id==='fairing-hook-off-l')
  const hookOn=sideGuide.on.findIndex(s=>s.id==='fairing-hookin-l')
  if(hookOff<0||hookOn<0)throw new Error('left fairing hook steps missing')
  const matrixChecks=[],shellPenetrations=[],masterPenetrations=[],wireIntersections=[]
  let baseline=null,detached=null,baselineUpper=null,baselineBracket=null,baselinePosition=null,detachedPosition=null

  for(const [phase,steps,index,values] of [
    ['off',sideGuide.off,hookOff,[0,.5,1,.5,0]],
    ['on',sideGuide.on,hookOn,[0,.5,1,.5,0]],
  ]){
    for(const t of values){
      const r=state(steps,phase,index,t)
      pose(model,r,'','')
      scene.updateMatrixWorld(true)
      if(!baselineBracket){baselineBracket=bracket.mesh.matrixWorld.clone();baselineUpper=upper.mesh.matrixWorld.clone()}
      const bracketMotion=bracket.mesh.matrixWorld.clone().multiply(baselineBracket.clone().invert())
      const upperMotion=upper.mesh.matrixWorld.clone().multiply(baselineUpper.clone().invert())
      const error=matrixError(bracketMotion,upperMotion)
      matrixChecks.push({phase,t,error})
      if(t===0&&phase==='off'){baseline=bracket.mesh.matrixWorld.clone();baselinePosition=new T.Vector3().setFromMatrixPosition(baseline)}
      if(t===1&&phase==='off'){detached=bracket.mesh.matrixWorld.clone();detachedPosition=new T.Vector3().setFromMatrixPosition(detached)}

    }
  }
  // Shell and bracket share a rigid transform, so test that relative geometry
  // once. Harness endpoints change during removal/installation; sample those
  // actual poses separately.
  pose(model,null,'','')
  scene.updateMatrixWorld(true)
  shellPenetrations.push(...intrusions(bracketMeshes,shellMeshes).map(x=>({...x,phase:'mounted',t:0})))
  const existingMeshes=[...meshes(regulator.mesh),...meshes(harness.mesh),...meshes(indicator.mesh)]
  masterPenetrations.push(...intrusions(existingMeshes,shellMeshes).map(x=>({...x,phase:'mounted',t:0})))
  const visibleFromLeft=outsideExposure(bracketMeshes,[...shellMeshes,...meshes(indicator.mesh)])
  for(const [phase,steps,index,values] of [
    ['off',sideGuide.off,hookOff,[0,.5,1]],
    ['on',sideGuide.on,hookOn,[0,.5,1]],
  ])for(const t of values){
    pose(model,state(steps,phase,index,t),'','')
    scene.updateMatrixWorld(true)
    wireIntersections.push(...intrusions(bracketMeshes,harnessMeshes).map(x=>({...x,phase,t})))
  }
  const indicatorGuide=guides.find(g=>g.key==='indicator')
  const indyOff=indicatorGuide.off.findIndex(s=>s.id==='indicator-off-indy')
  if(indyOff<0)throw new Error('independent indicator procedure missing')
  const leftIndyOff=indicatorGuide.off.map((step,i)=>i===indyOff?{...step,side:'L'}:step)
  for(const t of [0,.5,1,.5,0]){
    pose(model,state(leftIndyOff,'off',indyOff,t),'','')
    scene.updateMatrixWorld(true)
    const bracketMotion=bracket.mesh.matrixWorld.clone().multiply(baselineBracket.clone().invert())
    const upperMotion=upper.mesh.matrixWorld.clone().multiply(baselineUpper.clone().invert())
    const error=matrixError(bracketMotion,upperMotion)
    matrixChecks.push({phase:'indy-off',t,error})
    if(!bracket.mesh.visible)throw new Error('left bracket disappeared during independent lamp handling')

  }
  const moved=baselinePosition&&detachedPosition?baselinePosition.distanceTo(detachedPosition):0
  return {
    pieceGroups:{bracket:bracket.group,regulator:regulator.group,upper:upper.group,indicator:indicator.group},
    bracketMeshes:bracketMeshes.map(m=>m.name),shellMeshes:shellMeshes.map(m=>m.name),harnessMeshes:harnessMeshes.map(m=>m.name),
    maxBracketToCowlMatrixError:Math.max(...matrixChecks.map(x=>x.error)),matrixChecks,
    fairingMoveDistanceMm:moved,shellPenetrations,masterPenetrations,
    visibleFromLeft,wireIntersections,
  }
}
`

const bundle = await build({
  stdin: { contents: source, resolveDir: project, sourcefile: 'bracket-assembly.ts', loader: 'ts' },
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2020',
  globalName: 'BracketAssembly', logLevel: 'silent',
})

const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--disable-gpu', '--disable-gpu-compositing', '--use-gl=angle', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(120_000)
  const staticPage = new URL('garage.html', base)
  await page.goto(staticPage.href, { waitUntil: 'domcontentloaded' })
  await page.setContent('<!doctype html><meta charset="utf-8"><title>Bracket assembly check</title>')
  await page.evaluate(pathname => history.replaceState(null, '', pathname), base.pathname)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(() => window.BracketAssembly.inspect())
  console.log('ASSEMBLY CHECK:', JSON.stringify({
    pieceGroups:result.pieceGroups,bracketPenetrations:result.shellPenetrations.map(x=>({mesh:x.sourceMesh,part:x.target,count:x.samples,points:x.points})),
    existingPenetrations:result.masterPenetrations.map(x=>({mesh:x.sourceMesh,part:x.target,count:x.samples,points:x.points})),

    visibleFromLeft:result.visibleFromLeft,
    wireIntersections:result.wireIntersections,maxBracketToCowlMatrixError:result.maxBracketToCowlMatrixError,
    fairingMoveDistanceMm:result.fairingMoveDistanceMm,
  }))
  assert.deepEqual(result.pieceGroups, { bracket: 'side', regulator: 'side', upper: 'side', indicator: 'indicator' })
  assert.equal(result.bracketMeshes.length, 3)
  assert.ok(result.shellMeshes.length > 0, 'actual fairing GLB meshes must load')
  assert.ok(result.harnessMeshes.some(name => name === 'indicator-wire-bundle'), 'assembled indicator lead must be present')
  assert.ok(result.maxBracketToCowlMatrixError < 1e-8,
    `bracket should share the fairing transform (max matrix error ${result.maxBracketToCowlMatrixError})`)
  assert.ok(result.fairingMoveDistanceMm > 1, 'hook removal should actually move the left fairing and bracket')
  // Test the support separately from existing lamp boot and housing contacts.
  assert.deepEqual(result.shellPenetrations, [], `bracket overlaps the mounted fairing: ${JSON.stringify(result.shellPenetrations)}`)
  assert.deepEqual(result.visibleFromLeft, [], `bracket is visible outside the panel/indicator mount: ${JSON.stringify(result.visibleFromLeft)}`)
  assert.deepEqual(result.wireIntersections, [], `bracket intersects assembled wiring: ${JSON.stringify(result.wireIntersections)}`)
  console.log(`PASS assembled left bracket: shared cowl motion ${result.fairingMoveDistanceMm.toFixed(2)} mm, no sampled bracket intrusion, exposure or wire intersection; ${result.harnessMeshes.length} loom meshes sampled across 6 poses`)
} finally {
  await browser.close()
}
