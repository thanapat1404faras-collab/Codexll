const canvas=$('view'),ctx=canvas.getContext('2d')
let yaw=.54,pitch=.49,zoom=1,drag
function camera(){yaw=map.theme==='fantasy'?-.32:.54;pitch=map.theme==='dungeon'?.8:.49;zoom=1;draw()}
function draw(){
 const {width:w,height:h}=canvas.getBoundingClientRect(),d=Math.min(2,devicePixelRatio)
 if(!w||!h||!map)return
 canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d)
 const sky=ctx.createLinearGradient(0,0,0,h),city=map.theme==='cyber',skyland=map.theme==='fantasy'
 const colors=city?['#21194c','#834691','#ff9079','#483066','#15152f']:skyland?['#4561a3','#96c6ef','#ffcfbd','#ac98c4','#3d416f']:['#261629','#8b3137','#ff8f46','#612838','#201828']
 colors.forEach((c,i)=>sky.addColorStop([0,.27,.47,.52,1][i],c));ctx.fillStyle=sky;ctx.fillRect(0,0,w,h)
 let seed=29;const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 for(let i=0;i<190;i++){ctx.fillStyle='rgba(255,255,255,'+rand()*.7+')';ctx.fillRect(w*rand(),h*rand()*.43,1.6,1.6)}
 const r=Math.min(h*.145,w*.13),sx=w*.66,sy=h*.28
 ctx.save();ctx.shadowColor='#ff865b';ctx.shadowBlur=50
 let sun=ctx.createLinearGradient(0,sy-r,0,sy+r);sun.addColorStop(0,'#fffad2');sun.addColorStop(1,'#ff9760')
 ctx.fillStyle=sun;ctx.beginPath();ctx.arc(sx,sy,r,0,7);ctx.fill();ctx.clip();ctx.shadowBlur=0
 if(city)for(let i=0;i<6;i++){ctx.fillStyle='#bc5f80';ctx.fillRect(0,sy+i*r*.16,w,i+1)}ctx.restore()
 for(let layer=0;layer<3;layer++){
   const base=h*(.47+layer*.022)
   ctx.fillStyle=[colors[1]+'77',colors[3]+'bb',colors[4]+'dc'][layer]
   for(let x=-12;x<w;){
     const ww=city?6+rand()*w/30:w/5,hh=h*(.02+rand()*.18)*(1-layer*.17)
     if(city){ctx.fillRect(x,base-hh,ww,hh+2);ctx.fillRect(x+ww*.5,base-hh*1.14,1.2,hh*.15)
       if(layer===2){ctx.save();ctx.fillStyle='#ffbc8f88';for(let y=base-hh+5;y<base;y+=6)if(rand()>.4)ctx.fillRect(x+2,y,ww*.6,1);ctx.restore()}}
     else {ctx.beginPath();ctx.moveTo(x-ww,base+2);ctx.lineTo(x+ww*.3,base-hh);ctx.lineTo(x+ww,base+2);ctx.fill()}
     x+=ww*(city?1:.55)
   }
 }
 for(let i=0;i<470;i++){ctx.fillStyle=rand()>.5?'#ffa89c30':'#9497ed20';ctx.fillRect(rand()*w,h*(.52+rand()*.48),rand()*42,1)}
 const cy=Math.cos(yaw),ss=Math.sin(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch)
 function project(x,y,z){const a=x*cy-z*ss,b=z*cy+x*ss;return [a,b*sp-y*cp,b*cp+y*sp]}
 const faces=[],pts=[]
 const shade=(hex,f)=>'rgb('+hex.slice(1).match(/../g).map(n=>Math.min(255,parseInt(n,16)*f)).join(',')+')'
 for(const p of map.parts){
   const [x,y,z]=p.position,[a,b,c]=p.size.map(v=>v/2),t=(p.rotationY||0)*Math.PI/180
   const verts=Array.from({length:8},(_,i)=>{let u=i&1?a:-a,v=i&2?b:-b,q=i&4?c:-c;return project(x+u*Math.cos(t)+q*Math.sin(t),y+v,z+q*Math.cos(t)-u*Math.sin(t))})
   pts.push(...verts)
   const neon=p.material==='Neon'
   for(const [indices,light] of [[[0,1,3,2],.73],[[4,6,7,5],.88],[[1,5,7,3],.62],[[0,2,6,4],.64],[[2,3,7,6],1.23]]){
     const poly=indices.map(i=>verts[i]),[A,B,C]=poly
     if((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0])<0)continue
     const depth=poly.reduce((s,v)=>s+v[2]/4,0)
     faces.push({poly,depth:p.id==='ground'||p.id==='floor'?-500:p.id==='road'?-450:p.name==='Lane'?-440:depth,color:shade(p.color,neon?1:light),neon,alpha:1-(p.transparency||0)})
   }
 }
 const X=pts.map(v=>v[0]),Y=pts.map(v=>v[1]),mx=Math.min(...X),my=Math.min(...Y),dx=Math.max(...X)-mx,dy=Math.max(...Y)-my
 let scale=Math.min(.91*w/dx,.66*h/dy)*zoom
 ctx.translate(w/2-(mx+dx/2)*scale,h*.566-(my+dy/2)*scale);ctx.scale(scale,scale)
 for(let {poly,color,neon,alpha} of faces.sort((a,b)=>a.depth-b.depth)){
   ctx.beginPath();poly.forEach(([x,y])=>ctx.lineTo(x,y));ctx.closePath()
   ctx.globalAlpha=alpha;ctx.fillStyle=color;ctx.strokeStyle=color;ctx.lineWidth=.32/scale;ctx.shadowColor=color;ctx.shadowBlur=neon?7:0;ctx.fill();ctx.stroke()
 }
}
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,yaw,pitch];canvas.setPointerCapture(e.pointerId)}
canvas.onpointermove=e=>{if(drag){yaw=drag[2]+(e.clientX-drag[0])*.01;pitch=Math.min(1.45,Math.max(.1,drag[3]+(e.clientY-drag[1])*.008));draw()}}
canvas.onlostpointercapture=()=>drag=null
function magnify(f){zoom=Math.max(.55,Math.min(4,zoom*f));draw()}
canvas.onwheel=e=>{e.preventDefault();magnify(e.deltaY>0?.91:1.1)}
$('plus').onclick=()=>magnify(1.2);$('minus').onclick=()=>magnify(.83);$('reset').onclick=camera
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('board').requestFullscreen()
new ResizeObserver(draw).observe(canvas)
