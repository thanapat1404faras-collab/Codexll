import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
registerHooks({resolve(id,ctx,next){
  if(id.startsWith('@/')) id=new URL('../src/'+id.slice(2),import.meta.url).href
  if((id.startsWith('.')||id.startsWith('file:')) && ctx.parentURL){
    const url=new URL(id+'.ts',ctx.parentURL)
    if(existsSync(url)) return next(url.href,ctx)
  }
  return next(id,ctx)
}})
