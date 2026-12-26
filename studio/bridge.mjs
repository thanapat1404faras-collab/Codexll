import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
export const host='127.0.0.1:4320'
const providers=new Map([
 ['ollama','http://127.0.0.1:11434/v1/chat/completions'],
 ['openai','https://api.openai.com/v1/chat/completions'],
 ['grok','https://api.x.ai/v1/chat/completions']
])
export function bridge(request=fetch){
 const token=randomUUID()
 let pending
 const html=readFileSync(new URL('../public/Aetherforge.html',import.meta.url),'utf8').replace('<title>', '<meta name="af-link" content="'+token+'"><title>')
 return createServer(async(req,res)=>{
   function end(code,content='',type='application/json'){
     res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'})
     res.end(content)
   }
   if(req.headers.host!==host)return end(403)
   if(req.method==='GET'&&req.url==='/')return end(200,html,'text/html; charset=utf-8')
   if(req.method==='GET'&&req.url==='/scene'&&req.headers['x-aetherforge']==='Studio'&&!req.headers.origin){
     if(!pending||pending.expires<Date.now())return end(404)
     const data=pending.data;pending=null;return end(200,data)
   }
   if(req.method!=='POST'||!['/models','/api/ai','/scene'].includes(req.url)||req.headers.origin!=='http://'+host||req.headers['x-aetherforge']!==token)return end(403)
   if(req.url==='/models'){
     try{
       const r=await request('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(3000),redirect:'error'})
       if(!r.ok)return end(503)
       const {models}=await r.json()
       return end(200,JSON.stringify(models.map(m=>m.name).filter(n=>typeof n==='string').slice(0,80)))
     }catch{return end(503)}
   }
   try{
     const chunks=[];let size=0
     for await(const chunk of req){if((size+=chunk.length)>160000)return end(413);chunks.push(chunk)}
     const data=Buffer.concat(chunks).toString()
     const map=JSON.parse(data)
     if(req.url==='/api/ai'){
       const {provider,model,system,user,apiKey}=map
       if(!providers.has(provider)||![model,system,user].every(v=>typeof v==='string'&&v.trim()&&v.length<4096))return end(400)
       const headers={'Content-Type':'application/json'}
       if(provider!=='ollama'){
         if(typeof apiKey!=='string'||!apiKey.trim())return end(401)
         headers.Authorization='Bearer '+apiKey
       }
       const controller=new AbortController()
       res.once('close',()=>controller.abort())
       try{
         const r=await request(providers.get(provider),{method:'POST',headers,redirect:'error',
           signal:AbortSignal.any([controller.signal,AbortSignal.timeout(58000)]),
           body:JSON.stringify({model,max_tokens:1100,messages:[{role:'system',content:system},{role:'user',content:user}]})})
         if(!r.ok)return end(r.status)
         const text=(await r.json()).choices?.[0]?.message?.content
         if(typeof text!=='string'||!text.trim())return end(502)
         return end(200,JSON.stringify({text}))
       }catch{return end(502)}
     }
     if(!Array.isArray(map.parts)||map.parts.length>400)return end(400)
     pending={data,expires:Date.now()+120000};end(202,'{}')
   }catch{end(400)}
 })
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 bridge().listen(4320,'127.0.0.1',()=>console.log('Aetherforge Link  http://'+host))
}
