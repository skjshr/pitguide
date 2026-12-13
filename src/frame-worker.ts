import {chassisSections,type ChassisInput} from './chassis'

// Geometry only. The main thread owns all materials, controls and WebGL.
self.onmessage=({data}:MessageEvent<ChassisInput>)=>{
 const meshes=Array.from(chassisSections(data))
 const transfer=meshes.flatMap(({positions,rgb,normals})=>[positions.buffer,rgb.buffer,normals.buffer])
 self.postMessage(meshes,{transfer})
}
