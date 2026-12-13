import { readdir,readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const [phase='off',side='R']=process.argv.slice(2)
assert.ok(['off','on'].includes(phase)&&['R','L'].includes(side))
const dir=resolve('render',process.argv[4]||'film-'+phase+'-'+side)
const numbers=(await readdir(dir)).filter(s=>/^frame-\d+\.png$/.test(s)).map(s=>Number(s.slice(6,-4))).sort((x,y)=>x-y)
const {phases}=JSON.parse(await readFile('render/tracks.json','utf8'))
const chapter=phases[phase].find(c=>c.id==='indicator-'+phase+'-'+side.toLowerCase())
const start=(phase==='on'?phases.off.reduce((n,c)=>n+c.count,0):0)+chapter.start+(phase==='off'?141:0)
assert.deepEqual(numbers,Array.from({length:99},(_,i)=>start+i),'Missing or stale Blender frames')
function ffmpeg(args){
 const proc=spawnSync('ffmpeg',['-hide_banner','-loglevel','error',...args],{cwd:dir,stdio:'inherit'})
 assert.equal(proc.status,0)
}
ffmpeg(['-y','-framerate','30','-start_number',String(start),'-i','frame-%04d.png','-an','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart','move.mp4'])
ffmpeg(['-xerror','-i','move.mp4','-f','null','-'])
ffmpeg(['-y','-i','move.mp4','-vf',"select='eq(n,0)+eq(n,25)+eq(n,50)+eq(n,75)+eq(n,98)',scale=420:-2,tile=3x2",'-frames:v','1','-q:v','2','review.jpg'])
console.log(phase,side,'Blender clip',numbers.length,'frames',dir)
