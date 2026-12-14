import * as T from 'three'
import type { Anchor } from './catalog/vehicle'

// The nominal driver model has a ~3.17 mm crest, a 4.65 mm lower washer
// radius and a bearing surface 0.05 mm below its origin. These offsets mate
// the illustration. They give no measurements for the OEM plate or screw.
export function hangerPlate(fixings: Anchor[],mm: number,material: T.Material) {
 // A schematic support, registered to the same estimated anchors as the
 // callouts. Leave the four bores open so the shanks can be seen through
 // the backing plate. This outline is not a drilling template.
 const plate=new T.Shape()
 plate.moveTo(-36,-58)
 plate.quadraticCurveTo(-36,-73,-22,-73)
 plate.lineTo(23,-73)
 plate.quadraticCurveTo(34,-73,34,-61)
 plate.lineTo(31,-37)
 plate.quadraticCurveTo(26,-5,31,37)
 plate.lineTo(34,61)
 plate.quadraticCurveTo(34,73,23,73)
 plate.lineTo(-22,73)
 plate.quadraticCurveTo(-36,73,-36,58)
 plate.lineTo(-37,29)
 plate.lineTo(-49,18)
 plate.lineTo(-49,-18)
 plate.lineTo(-37,-29)
 plate.closePath()
 for(const {position:[x,,d]} of fixings){
  const bore=new T.Path()
  bore.absarc(x-258,-d,3.85/mm,0,Math.PI*2,true)
  plate.holes.push(bore)
 }
 const holder=new T.Mesh(new T.ExtrudeGeometry(plate,{depth:3,bevelThickness:.45,bevelSize:.18,bevelSegments:2,curveSegments:8}),material)
 holder.name='hanger-plate-estimate'
 holder.scale.setScalar(mm)
 holder.rotation.x=-Math.PI/2

 return holder
}
export function hangerCentre(h:number,mm:number):[number,number,number] {
 return [258,h+3+.45+.05/mm,0]
}
