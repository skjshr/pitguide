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
  selectSide?: boolean
  confidence: 'manual' | 'unverified'
  motion: string
  side: Side
}
export type Guide = Record<Phase, Step[]> & {key:string, name:string, benchAfter?:string, highlightGroup?:string}
