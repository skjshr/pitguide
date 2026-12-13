import type * as T from 'three'
import type {Piece} from './model'

// The guided hook shot looks through the near fairing. Without a local
// cutaway the far shell and wiring project onto the slot mouth. Keep the
// near tongue, its stationary bridge and leads, frame, tank and forks.
// Only the guided draw is filtered. Orbit, inspection and picking use the
// real assembly, including parts that were already hidden by the procedure.
export function hookBackdrop(pieces:readonly Piece[]){
 function layers(far:'R'|'L'){
  return pieces.filter(({id,group,mesh})=>{
   if(id==='cockpit'||id==='screenC')return true
   if(group==='connector'||group==='fastener'||group==='hole')return mesh.userData.side===far
   if(id==='regL'||id==='regulatorBracketL')return far==='L'
   return id.endsWith(far)&&(group==='side'||group==='nose'||group==='indicator'||
    id.startsWith('loom')||id.startsWith('receiver')||id.startsWith('stud'))
  }).map(piece=>piece.mesh)
 }
 const omit={R:layers('L'),L:layers('R')}
 const hidden:T.Object3D[]=[]
 return (side:'R'|'L',draw:()=>void)=>{
  for(const o of omit[side])if(o.visible){hidden.push(o);o.visible=false}
  try{draw()}finally{
   for(const o of hidden)o.visible=true
   hidden.length=0
  }
 }
}
