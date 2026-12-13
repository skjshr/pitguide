import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

type Position=(x:number,h:number,d:number)=>T.Vector3

/**
 * Approximate exterior of the left side regulator/rectifier (T1305123).
 * The profile coordinates preserve the existing CAD footprint. OEM evidence
 * supports a black finned housing; the bracket is a separate item (T1300048),
 * and wiring/connectors remain in their existing animated groups. No holes,
 * pin layout, or hidden internals are inferred here.
 */
export function regulator(pos:Position):T.Group{
 const scale=pos(1,0,0).distanceTo(pos(0,0,0))
 const root=new T.Group()
 root.name='regulator-housing'
 const casing=new T.MeshStandardMaterial({color:0x202226,roughness:.48,metalness:.42})
 const fin=new T.MeshStandardMaterial({color:0x292b2e,roughness:.4,metalness:.48})
 const edge=new T.MeshStandardMaterial({color:0x34363a,roughness:.43,metalness:.45})

 const rounded=(name:string,w:number,h:number,depth:number,x:number,y:number,d:number,r:number,mat:T.Material)=>{
  const geometry=new RoundedBoxGeometry(w*scale,h*scale,depth*scale,3,r*scale)
  const mesh=new T.Mesh(geometry,mat)
  mesh.name=name
  mesh.position.copy(pos(x,y,d))
  mesh.castShadow=true
  mesh.receiveShadow=true
  root.add(mesh)
  return mesh
 }

 // Convert all source-profile dimensions with the same scale used by pos().
 // The housing retains the old asset's approx. 74 x 64 x 12 profile footprint.
 rounded('cast-housing',74,64,12,927.5,359,-97,2.6,casing)

 // Supplier photos show the finned face and wire exits, but the OEM manual
 // does not specify which side faces inward on the installed bike. Present
 // the photographed fin face on d=-91 for the current inside view. The
 // opposite d=-103 face remains a smooth dark casting. The central band and
 // rib spacing are illustrative, not measured OEM dimensions.
 const finRows=[333,338,343,348,353,365,370,375,380,385]
 finRows.forEach((h,i)=>rounded(`cooling-fin-${i+1}`,72,1.55,4.2,927.5,h,-89.05,.75,i%3===0?edge:fin))

 // These tie into the rib ends and the inner face at d=-91. Their dimensions
 // are profile-scaled too, so the cast edges touch rather than float.
 rounded('left-fin-cheek',2.2,60.5,4.2,892.2,359,-89.05,1,edge)
 rounded('right-fin-cheek',2.2,60.5,4.2,962.8,359,-89.05,1,edge)
 rounded('upper-perimeter',69,2.1,4.2,927.5,389.2,-89.05,.8,edge)
 rounded('lower-perimeter',69,2.1,4.2,927.5,328.8,-89.05,.8,edge)

 return root
}
