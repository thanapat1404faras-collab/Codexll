const $=id=>document.getElementById(id)
const presets={cyber:['Neon Harbor',$('brief').value,'ย่านไซเบอร์พังก์ ไฟสีม่วง รายละเอียดแน่น'],fantasy:['Sakura Heights','เกาะลอยฟ้าสีชมพู มีประตูโทริอิและซากุระ','เส้นทางลอยฟ้าสีทอง ต้นไม้เยอะ'],dungeon:['Ember Vault','ดันเจี้ยนลาวาสีแดง เสาหินและสะพาน','ดันเจี้ยนลึกลับ เปลวไฟสีม่วง รายละเอียดน้อย']}
let map,theme='cyber',base,historyList=[],active
const provider=$('provider'),brief=$('brief'),title=$('title'),modal=$('modal')
const models={ollama:'',openai:'gpt-4.1-mini',grok:'grok-4.7'},keys={}
const link=document.querySelector('meta[name=af-link]')
const online=location.protocol!=='file:'&&!link
$('classic').hidden=!online
if(!online)$('classic').style.display='none'
function show(id,label){
 $('heading').textContent=label
 for(const s of modal.querySelectorAll('section'))s.hidden=s.id!==id
 modal.showModal()
}
$('close').onclick=()=>modal.close()
function selectTheme(t){
 theme=t
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.t===t))
}
function render(m){
 map=m;$('mapName').textContent=m.name
 $('counts').textContent=m.parts.length+' ชิ้น　 /　 '+m.lights.length+' แหล่งแสง　 /　 '+m.emitters.length+' เอฟเฟกต์'
 camera()
}
function report(s){$('notice').textContent=s}
function localPlan(text){
 const accent=[['ม่วง|purple','#b076ff'],['ชมพู|pink','#ff77ad'],['ทอง|gold','#ffcc52'],['แดง|red\\b','#ff422c'],['เขียว|green','#64f392'],['ฟ้า|blue','#47ecff']].find(([r])=>new RegExp(r,'i').test(text))?.[1]
 const n=text.match(/(\d+)\s*(ต้น|ชั้น|แถว|trees|floors)/i)?.[1]
 return {accent,count:n?Number(n):/น้อย|sparse/.test(text)?3:/เยอะ|แน่น|dense/.test(text)?11:7}
}
function apply(t,plan){
 render(world(core.buildMap,t,title.value.trim()||presets[t][0],plan))
}
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>{
 selectTheme(btn.dataset.t);title.value=presets[theme][0];brief.value=presets[theme][1];apply(theme,localPlan(brief.value));report('');$('status').textContent='พรีวิวแม่แบบ · ลากเพื่อหมุน'
}
$('inspire').onclick=()=>brief.value=presets[theme][brief.value===presets[theme][1]?2:1]
$('settings').onclick=()=>{
 const id=provider.value
 $('checkModels').hidden=!link||id!=='ollama';$('availableModels').textContent=''
 $('model').disabled=id==='local';$('model').value=models[id]||'';$('keyrow').hidden=!['openai','grok'].includes(id);$('key').value=keys[id]||''
 $('privacy').textContent=id==='local'?'โหมดในเครื่องใช้แม่แบบและคำสำคัญ เช่น สีม่วง สีทอง 5 ต้น หรือ 8 ชั้น ไม่เรียก AI':id==='ollama'?'ใช้โมเดลที่ติดตั้งไว้ใน Ollama ที่ 127.0.0.1:11434':'เมื่อกดสร้าง ระบบส่งคำอธิบายให้ผู้ให้บริการที่เลือก อาจมีค่าใช้จ่าย คีย์อยู่ในหน่วยความจำของแท็บนี้เท่านั้น'
 show('config','ตั้งค่า • '+provider.selectedOptions[0].textContent)
}
provider.onchange=()=>{if(provider.value!=='local')$('settings').click()}
$('save').onclick=()=>{models[provider.value]=$('model').value.trim();keys[provider.value]=$('key').value.trim();$('key').value='';modal.close()}
async function planAI(id,t,text,signal){
 const system='Return only a JSON object {"accent":"#RRGGBB","count":7,"props":[[x,y,z,width,height,depth,"#RRGGBB","Metal"]]}. Design up to 24 decorative blocks following the brief for '+t+'. Use 2-12 details, Metal Wood Slate Neon Grass Glass SmoothPlastic. Y is up. '+({cyber:'Road along x, decorate sidewalks z=+/-10 at y=1, x=-60..60.',fantasy:'Decorate spawn island x,z=-12..12 ground y=1.5.',dungeon:'Decorate around walls x=-40..40 z=+/-26 ground y=1.'})[t]
 const endpoint={ollama:'http://127.0.0.1:11434/v1/chat/completions',openai:'https://api.openai.com/v1/chat/completions',grok:'https://api.x.ai/v1/chat/completions'}[id]
 const headers={'Content-Type':'application/json'}
 const proxy=!!link||(online&&id!=='ollama')
 if(link)headers['X-Aetherforge']=link.content
 if(!proxy&&keys[id])headers.Authorization='Bearer '+keys[id]
 const payload=proxy?{provider:id,model:models[id],system,user:text,apiKey:keys[id],maxTokens:1100}:{model:models[id],messages:[{role:'system',content:system},{role:'user',content:text}],max_tokens:1100}
 const res=await fetch(proxy?'/api/ai':endpoint,{method:'POST',headers,signal,redirect:'error',body:JSON.stringify(payload)})
 if(!res.ok)throw Error(res.status===429?'โควตาเต็ม ลองใหม่ภายหลัง':'AI ตอบกลับ HTTP '+res.status)
 const json=await res.json(),raw=json.text||json.choices?.[0]?.message?.content
 if(typeof raw!=='string')throw Error('ไม่มีข้อมูลจาก AI')
 const result=JSON.parse(raw.replace(/^```(?:json)?|\s*```$/gi,''))
 if(!result||!Array.isArray(result.props)||!/^#[\da-f]{6}$/i.test(result.accent))throw Error('ข้อมูลจาก AI ไม่ครบ')
 return result
}
$('generate').onclick=async()=>{
 if(active){active.abort();return}
 const t=theme,id=provider.value,text=brief.value.trim()||title.value.trim()
 if(!text)return report('กรุณาระบุชื่อหรือคำอธิบายแมพ')
 if(id!=='local'&&(!models[id]||(id!=='ollama'&&!keys[id])))return $('settings').click()
 active=new AbortController()
 const timer=setTimeout(()=>active?.abort(),60000)
 const controls=document.querySelectorAll('.panel button:not(#generate),.panel input,.panel textarea,select,header button,#recent')
 controls.forEach(e=>e.disabled=true)
 const old=$('generate').innerHTML;$('generate').textContent='ยกเลิก';report('')
 try{
  const plan=id==='local'?localPlan(text):await planAI(id,t,text,active.signal)
  apply(t,plan)
  historyList.unshift({t,text,name:map.name,plan});historyList=historyList.slice(0,10)
  try{localStorage.setItem('af-history',JSON.stringify(historyList))}catch{}
  $('status').textContent='สร้างแล้ว · '+provider.selectedOptions[0].textContent
 }catch(e){report(active.signal.aborted?'ยกเลิกหรือหมดเวลา':e.message+' · ตรวจโมเดล การเชื่อมต่อ และสิทธิ์ของเบราว์เซอร์ หรือใช้โหมดในเครื่อง')}
 finally{clearTimeout(timer);active=null;controls.forEach(e=>e.disabled=false);$('generate').innerHTML=old}
}
try{const h=JSON.parse(localStorage.getItem('af-history'));if(Array.isArray(h))historyList=h.slice(0,10)}catch{}
$('recent').onclick=()=>{
 $('history').textContent=historyList.length?'':'ยังไม่มีประวัติ'
 for(const item of historyList){
 const b=document.createElement('button');b.textContent=item.name+' · '+item.t
 b.onclick=()=>{selectTheme(item.t);title.value=item.name;brief.value=item.text;apply(theme,item.plan);modal.close()}
 $('history').append(b)
 }
 show('history','10 แมพล่าสุด')
}
function download(name,data){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data]));a.download=name.replace(/[\\/:*?"<>|]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('open').onclick=()=>$('file').click()
$('file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return
 e.target.value='';base=null;$('merge').hidden=true
 try{
  if(f.size>12000000||!/[.]rbx[lm]x?$/i.test(f.name))throw Error()
  const data=new Uint8Array(await f.arrayBuffer()),bin=String.fromCharCode(...data.slice(0,8))==='<roblox!'
  const raw=bin?data:new TextDecoder().decode(data)
  if(!bin&&new DOMParser().parseFromString(raw,'application/xml').documentElement.nodeName!=='roblox')throw Error()
  const info=bin?core.parseBinaryPlace(data,f.name):core.parseRobloxXml(raw,f.name)
  base={raw,bin,name:f.name};$('merge').hidden=false;$('merge').textContent='บันทึกสำเนารวมกับ '+f.name
  report('เชื่อมไฟล์ '+f.name+' · '+info.counts.parts+' ชิ้นเดิม · พรีวิวแสดงเฉพาะส่วนที่จะเพิ่ม กดดาวน์โหลดเพื่อบันทึกสำเนารวม')
 }catch{report('อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์ Roblox ขนาดไม่เกิน 12 MB')}
}
$('download').onclick=()=>show('exports','ดาวน์โหลด')
$('newplace').onclick=$('place').onclick=()=>download(map.name+'.rbxlx',core.buildPlaceXml(map))
$('rbx').onclick=()=>download(map.name+'.rbxmx',core.buildRbxmx(map,[],''))
$('blend').onclick=()=>download(core.blenderScriptName(map.name),core.buildBlenderScript({mapName:map.name,models:core.designHeroModels(map.name,null,map)}))
$('merge').onclick=()=>{
 try{
 const artifacts={map,theme:map.theme,scripts:[],vfxScript:''}
 const data=base.bin?core.mergeBinaryPlace(base.raw,artifacts):core.mergeGeneratedIntoMap(base.raw,artifacts)
 if(base.bin)core.parseBinaryPlace(data,base.name)
 else if(new DOMParser().parseFromString(data,'application/xml').querySelector('parsererror'))throw Error()
 download('AF_'+base.name,data)
 }catch{modal.close();report('รวมไฟล์ไม่สำเร็จ กรุณาดาวน์โหลดเป็นโมเดลแยก')}
}
$('send').onclick=()=>{
 let data=JSON.stringify(map,(k,v)=>['id','anchored'].includes(k)?undefined:v),sep='='
 while(data.includes(']'+sep+']'))sep+='='
 $('command').value='do\n'+importer+'\nlocal model=createScene(game:GetService("HttpService"):JSONDecode(['+sep+'['+data+']'+sep+']))\nmodel.Parent=workspace\ngame:GetService("Selection"):Set({model})\nend'
 $('queue').hidden=!link; $('message').textContent='';show('transfer','Roblox Studio')
}
$('copy').onclick=async()=>{
 $('command').select()
 try{await navigator.clipboard.writeText($('command').value);$('message').textContent='คัดลอกแล้ว'}catch{$('message').textContent='กด Ctrl+C เพื่อคัดลอก'}
}

$('queue').onclick=async()=>{
 try{
 const r=await fetch('/scene',{method:'POST',headers:{'X-Aetherforge':link.content},body:JSON.stringify(map)})
 if(!r.ok)throw Error()
 $('message').textContent='กด Import scene ในปลั๊กอินภายใน 2 นาที'
 }catch{$('message').textContent='ส่งไม่สำเร็จ เปิดเซิร์ฟเวอร์ใหม่แล้วรีเฟรชหน้าเว็บ'}
}

$('checkModels').onclick=async()=>{
 const b=$('checkModels');b.disabled=true
 try{
  const response=await fetch('/models',{method:'POST',headers:{'X-Aetherforge':link.content}})
  if(!response.ok)throw Error()
  const names=await response.json()
  if(provider.value!=='ollama')return
  $('availableModels').textContent=''
  for(const name of names)$('availableModels').append(new Option(name,name))
  if(names.length&&!names.includes($('model').value))$('model').value=names[0]
  $('privacy').textContent=names.length?'พบ '+names.length+' โมเดล เลือกชื่อแล้วกดตกลง':'Ollama ทำงานอยู่ แต่ยังไม่มีโมเดล'
 }catch{if(provider.value==='ollama')$('privacy').textContent='ติดต่อ Ollama ไม่ได้ ลองเปิด Ollama หรือเลือกโหมดในเครื่อง'}
 finally{b.disabled=false}
}

function openSetup(){
 $('setupFeedback').textContent=''
 show('setup','เชื่อมต่อ AI')
 $('oaKey').focus()
}
modal.onclose=()=>{for(const id of ['oaKey','xKey','key'])$(id).value=''}
$('manage').onclick=()=>{modal.close();openSetup()}
$('connect').onclick=()=>{
 const a=$('oaKey').value.trim(),b=$('xKey').value.trim()
 if(!a&&!b){$('setupFeedback').textContent='กรอกคีย์อย่างน้อยหนึ่งช่อง หรือเลือกใช้แบบไม่ใส่คีย์';return}
 if([a,b].some(k=>k&&(/\s/.test(k)||k.length<12))||(a&&a===b)){
  $('setupFeedback').textContent='ตรวจว่าคัดลอกคีย์ครบ ไม่มีช่องว่าง และใช้แยกกันแต่ละบริการ';return
 }
 if(a)keys.openai=a
 if(b)keys.grok=b
 provider.value=a?'openai':'grok'
 $('oaKey').value=$('xKey').value=''
 $('status').textContent='ตั้งค่าคีย์แล้ว · ยังไม่ได้ทดสอบ API'
 modal.close()
}
$('skip').onclick=()=>{provider.value='local';modal.close()}
$('forget').onclick=()=>{
 for(const id of Object.keys(keys))delete keys[id]
 $('key').value=$('oaKey').value=$('xKey').value=''
 provider.value='local';$('status').textContent='ล้างคีย์แล้ว';modal.close()
}
if(location.pathname && (link||location.protocol==='file:'||location.hash==='#setup'))openSetup()
