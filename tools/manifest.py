import json,pathlib,hashlib,mimetypes
L={}
def add(f,p):
 data=f.read_bytes();L[p]={'s':len(data),'sha':hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest(),'type':mimetypes.guess_type(str(f))[0] or 'application/octet-stream'}
for f in sorted(pathlib.Path('out').rglob('*')):
 if f.is_file():add(f,str(f)[4:])
shared=json.loads(pathlib.Path('shared.json').read_text())
for k,v in L.items():
 v['prefix']='v1/' if k in shared and v['sha']==shared[k] else 'studio-v2/'
json.dump(L,open('files.json','w'))
pathlib.Path('worker.mjs').write_text('const files = '+json.dumps(L,separators=(',',':'))+'\n'+pathlib.Path('cloudflare/worker.mjs').read_text())
