export type Phase = 'off' | 'on'
export type Side = 'R' | 'L' | 'C' | 'B'
export type Point = [number, number, number]
export interface Step {
  id: string
  title: string
  loc: string
  body: string
  legend?: string
  note: string
  alert?: string
  ref: string
  check: string
  tool: string
  torque?: string
  partNo?: string
  handoff?: string
  selectSide?: boolean
  sideSteps?: Record<'R'|'L',string>
  // One authored movement can have multiple separately checked chapters.
  // parked is defined when all fasteners stay off (true) or seated (false).
  clip?: { from:number, to:number, seconds:number, parked?:boolean }
  confidence: 'manual' | 'unverified'
  motion: string
  side: Side
}
export type Guide = Record<Phase, Step[]> & {key:string, name:string, benchAfter?:string, highlightGroup?:string}
