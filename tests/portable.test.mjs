import {readXml} from 'rbx-dom'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {bridge,host} from '../studio/bridge.mjs'
import {Readable} from 'node:stream'
const html=readFileSync('public/Aetherforge.html','utf8')
function app(pathname=""){
 const el={},noop=()=>{},ctx=new Proxy({createLinearGradient:()=>({addColorStop:noop})},{get:(x,k)=>x[k]??noop})
 for(const [,id] of html.matchAll(/\bid=(\w+)/g))el[id]={value:'',style:{},classList:{toggle:noop},getBoundingClientRect:()=>({width:850,height:600}),getContext:()=>ctx,querySelectorAll:()=>[],focus:noop,showModal(){this.open=true},close:noop,selectedOptions:[{}]}
 Object.assign(el.title,{value:'Harbor'});el.provider.value='local'
 const box={location:{protocol:'file:',pathname},document:{getElementById:id=>el[id],querySelector:()=>null,querySelectorAll:()=>[]},devicePixelRatio:1,ResizeObserver:class{observe(){}},TextEncoder,TextDecoder,AbortController,setTimeout,clearTimeout}
 box.self=box
 vm.createContext(box)
 for(const [,js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(js,box)
 return {el,box,run:js=>vm.runInContext(js,box)}
}
for(const t of ['cyber','fantasy','dungeon'])test(t+' preview, model and import',async()=>{
 const {el,run}=app()
 run('selectTheme("'+t+'")')
 el.title.value='Sky ]=] ไทย "'
 el.brief.value='สีม่วง 8 ชั้น'
 await el.generate.onclick()
 assert.equal(run('map.theme'),t)
 assert.equal(run('map.lights[0].color'),'#b076ff')
 assert.ok(run('map.parts.length')>30)
 assert.equal(run('core.parseRobloxXml(core.buildRbxmx(map,[],"")).counts.parts'),run('map.parts.length+map.lights.length+map.emitters.length'))
 const result=readXml(Buffer.from(run('core.buildRbxmx(map,[],"")')))
 assert.match(Buffer.from(result.toXml()).toString(),/NumberRange name="Lifetime"/)
 const place=readXml(Buffer.from(run('core.buildPlaceXml(map)')))
 const all=Array.from(place.descendants())
 const workspace=all.find(i=>i.className==='Workspace')
 assert.equal(all.filter(i=>i.className==='SpawnLocation').length,1)
 assert.equal(all.find(i=>i.className==='SpawnLocation').parent,workspace.referent)
 assert.equal(all.find(i=>i.className==='Model').parent,workspace.referent)
 assert.ok(all.some(i=>i.className==='Lighting'))
 assert.ok(!all.some(i=>i.className.endsWith('Script')))
 el.send.onclick();assert.match(el.command.value,/JSONDecode\(\[==\[/)
 assert.doesNotMatch(el.command.value,/Destroy\(/)
})
test('AI plan bounds and error recovery',async()=>{
 const {el,box,run}=app()
 el.provider.value='ollama';run("models.ollama='test'")
 box.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify({accent:'#112233',count:900,props:[[1,2,3,1,2,3,'#444444','Wood'],[0,1,2,900,2,3,'#888888','Wood']]})}}]})
 await el.generate.onclick();assert.equal(run("map.parts.filter(p=>p.name==='AI_Prop').length"),1)
 box.fetch=async()=>new Response('',{status:429})
 await el.generate.onclick();assert.match(el.notice.textContent,/โควตา/)
 assert.equal(run('active'),null)
})
test('local bridge checks origin and consumes scene once',async()=>{
 const server=bridge()
 const ask=(method,url,headers={},body='')=>new Promise(resolve=>{
 const req=Object.assign(Readable.from([Buffer.from(body)]),{method,url,headers:{host,...headers}})
 let status;server.emit('request',req,{writeHead:s=>status=s,end:data=>resolve({status,data})})
 })
 const token=(await ask('GET','/')).data.match(/af-link" content="([^"]+)/)[1]
 const h={'x-aetherforge':token,origin:'http://'+host}
 assert.equal((await ask('POST','/scene',{...h,origin:'https://example.com'})).status,403)
 assert.equal((await ask('POST','/scene',h,'{"parts":[]}')).status,202)
 for(const status of [200,404])assert.equal((await ask('GET','/scene',{'x-aetherforge':'Studio'})).status,status)
})

test('bridge discovers Ollama models and forwards only the selected provider',async()=>{
 const calls=[]
 const server=bridge(async(url,opts)=>{
  calls.push([url,opts])
  return Response.json(url.endsWith('/tags')?{models:[{name:'local:test'}]}:{choices:[{message:{content:'ok'}}]})
 })
 const ask=(url,body={},token='')=>new Promise(resolve=>{
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{url,method:url==='/'?'GET':'POST',headers:{host,origin:'http://'+host,'x-aetherforge':token}})
  let status
  server.emit('request',req,{once:()=>{},writeHead:s=>status=s,end:data=>resolve({status,data})})
 })
 const token=(await ask('/')).data.match(/af-link" content="([^"]+)/)[1]
 assert.equal((await ask('/models')).status,403)
 assert.deepEqual(JSON.parse((await ask('/models',{},token)).data),['local:test'])
 const params={model:'local:test',system:'plan',user:'city',apiKey:'test-only'}
 assert.equal((await ask('/api/ai',{...params,provider:'other'},token)).status,400)
 for(const provider of ['ollama','grok','openai']){
  const result=await ask('/api/ai',{...params,provider},token)
  assert.equal(result.status,200)
  assert.equal(calls.at(-1)[1].headers.Authorization,provider==='ollama'?undefined:'Bearer test-only')
  assert.equal(JSON.parse(result.data).text,'ok')
 }
 assert.equal(calls.length,4)
})

test('setup assigns separate provider keys in memory and clears both',()=>{
 const {el,run}=app('/Aetherforge.html')
 assert.equal(el.modal.open,true)
 assert.equal(el.heading.textContent,'เชื่อมต่อ AI')
 el.oaKey.value='fake-openai-test';el.xKey.value='fake-grok-test'
 el.connect.onclick()
 assert.equal(el.provider.value,'openai')
 assert.equal(el.oaKey.value+el.xKey.value,'')
 assert.equal(run('keys.grok'),'fake-grok-test')
 assert.equal(run('keys.openai'),'fake-openai-test')
 el.forget.onclick()
 assert.equal(run('Object.keys(keys).length'),0)
 assert.equal(el.provider.value,'local')
})
