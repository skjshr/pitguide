import * as T from 'three'

// Lamp-local millimetres. The wire passes the oblong opening near (1016,336).
// Only its routing is illustrated. The wire jacket color is kept neutral:
// the available service manual does not identify the factory wire colors.
// The free end, slack, thread length and clearance are estimates, and the
// connector shape is unknown.
export function mountIndicatorLead(lamp:T.Group){
  const wire=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:0x17191c,roughness:.8,metalness:.02}))
  wire.name='indicator-lead-wire'
  wire.visible=false
  lamp.add(wire)
}

export function indicatorLead(lamp:T.Object3D,sign:number,pull:number|null,unscrew=0){
  const wire=lamp.getObjectByName('indicator-lead-wire') as T.Mesh|undefined
  const head=lamp.getObjectByName('indicator-fixing')
  if(!wire||!head)return
  const travel=pull??0
  // Withdraw the fastener before lifting the lamp, then park it to the
  // side of the hole. Seek and installation poses are absolute.
  const out=T.MathUtils.smoothstep(unscrew,0,.73)
  const clear=T.MathUtils.smoothstep(unscrew,.73,1)
  head.position.set(-10-32*clear,26*clear,sign*(-2.4+27*out-travel))
  head.rotation.z=sign*5*Math.PI*out
  head.getObjectByName('indicator-shank')!.visible=pull!==null
  wire.visible=pull!==null
  if(!wire.visible||wire.userData.travel===travel)return
  const length=92
  const exposed=Math.min(travel,length)
  const pts:T.Vector3[]=[]
  for(let i=0;i<=28;i++){
    const u=i/28, d=u*length
    const behind=Math.max(0,d-exposed)
    const loose=Math.max(0,travel-length)
    // Keep the portion in the aperture straight until the tip is clear.
    const bend=Math.max(0,behind-9)
    const sag=Math.max(0,loose-4)*u*u*.48
    pts.push(new T.Vector3(5-bend*.25,-bend*.31-sag,sign*(-11-d+bend*.08)))
  }
  wire.geometry.dispose()
  wire.geometry=new T.TubeGeometry(new T.CatmullRomCurve3(pts),32,1.85,10,false)
  wire.userData.travel=travel
}
