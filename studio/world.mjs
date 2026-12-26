export function world(buildMap,theme,name,plan={}) {
  const m=buildMap(theme,name)
  const palette={fantasy:'#ff7147',cyber:'#49f5ff',dungeon:'#ffa136'}
  const accent=/^#[0-9a-f]{6}$/i.test(plan.accent)?plan.accent:palette[theme]
  const count=Number.isInteger(plan.count)?Math.max(2,Math.min(12,plan.count)):7
  const add=(name,x,y,z,w,h,d,color,material='SmoothPlastic',solid=true)=>{
    m.parts.push({name,id:'detail'+m.parts.length,position:[x,y,z],size:[w,h,d],color,material,anchored:true,canCollide:solid,shape:'block'})
  }
  if(theme==='fantasy'){
    for(const p of m.parts){
      if(['spawn','finish','check','garden'].includes(p.id)){
        const [x,y,z]=p.position,w=p.size[0]
        p.color='#73bea1'
        for(let k=1;k<=4;k++)add('Rock',x,y-3*k,z,w-k*2.9,3.2,w-k*2.9,['','#47536b','#39415c','#2a3550','#232c48'][k],'Slate')
      }
      if(p.id.startsWith('hop'))p.color='#537087'
      if(p.id.startsWith('glow'))p.color=accent
    }
    m.parts=m.parts.filter(p=>!['crystal','cave','cloud1','cloud2'].includes(p.id))
    for(const x of [-6,6])add('Torii',x,9,-4,1.5,15,1.5,accent,'Wood')
    add('Lintel',0,14,-4,18,1,1,accent)
    add('Roof',0,17,-4,21,1.5,2,'#35283a')
    for(let k=0;k<3;k++){
      add('Sanctuary',108,19+k*5,0,11-k*2,5,10-k*2,'#f9dcb6')
      add('Eaves',108,22+k*5,0,17-k*3,1.5,16-k*3,'#293453')
      add('Lantern',108,19+k*5,5-k,5-k,2,.5,accent,'Neon')
    }
    for(let i=0;i<count;i++){
      let [x,y,z]=[[-10,2,8],[10,2,-10],[16,3,23],[86,12,-5],[115,15,7],[101,15,-7],[24,3,18],[-11,2,-9],[115,15,-7],[77,12,5],[21,3,25],[8,2,10]][i]
      add('Trunk',x,y+3,z,1.4,7,1.4,'#543749','Wood')
      for(let k=0;k<4;k++)add('Bloom',x+[-2,2,0,0][k],y+7+k,z+[0,1,-2,0][k],6,3,5,['#de5476','#f78898','#ffabb0','#ffc3be'][k],'Grass',false)
    }
    for(let i=0;i<3;i++)add('Cascade',-4+i*2,-7,14,2,17-i*2,1,['#69dce6','#b0fafc','#44bada'][i],'Glass',false)
  } else if(theme==='cyber'){
    for(const p of m.parts.filter(p=>p.name.startsWith('Tower_'))){
      const [x,y,z]=p.position
      p.color=z>0?'#343461':'#484274'
      add('Penthouse',x,2*y+1,z,8,2,8,'#282443','Metal')
      for(let k=1;k<=count;k++){
        const h=2*y*k/(count+1)
        add('Windows',x,h,z,12.15,.45,12.15,k%3?accent:'#fd69ab','Neon',false)
      }
      add('Beacon',x,2*y+2,z,.5,5,.5,accent,'Neon')
    }
    for(let i=-6;i<=6;i++)add('Lane',i*10,1.28,0,5,.05,.4,'#f9ca87')
  } else {
    for(let i=0;i<count;i++){
      for(const z of [-32,32])add('Rune',-38+76*i/(count-1),9,z,1,15,1,accent,'Neon',false)
    }
    for(const p of m.parts)if(p.id==='lava')p.color=accent
  }
  for(const p of m.parts)p.anchored=true
  for(const l of m.lights)l.color=accent
  const materials=['Metal','Wood','Slate','Neon','Grass','Glass','SmoothPlastic']
  for(const a of Array.isArray(plan.props)?plan.props.slice(0,24):[]){
    if(!Array.isArray(a)||a.length!==8||!a.slice(0,6).every(Number.isFinite)||!a.slice(0,3).every(v=>Math.abs(v)<=150)||!a.slice(3,6).every(v=>v>=.1&&v<=40)||!/^#[a-f0-9]{6}$/i.test(a[6])||!materials.includes(a[7]))continue
    add('AI_Prop',...a,false)
  }
  return m
}
