import original from './original.mjs'
import side from './side.mjs'
const guide = '/triumph/daytona-675r/2014/side/'
export default {
  fetch(request, env, ctx) {
    const path = new URL(request.url).pathname
    const useSide = path === '/' || path === '/index.html' || path === guide.slice(0,-1) || path.startsWith(guide)
    return (useSide ? side : original).fetch(request, env, ctx)
  }
}
