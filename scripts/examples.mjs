import {mkdirSync,writeFileSync} from 'node:fs'
import {readXml} from 'rbx-dom'
import {world} from '../studio/world.mjs'
import {buildMap} from '../src/lib/maps.ts'
import {buildPlaceXml} from '../src/lib/rbxmx.ts'
mkdirSync('examples',{recursive:true})
for(const [type,name] of [['cyber','NeonHarbor'],['fantasy','SakuraHeights'],['dungeon','EmberVault']]){
 const map=world(buildMap,type,name)
 const data=Buffer.from(buildPlaceXml(map))
 const instances=Array.from(readXml(data).descendants())
 if(instances.filter(x=>x.className==='SpawnLocation').length!==1||instances.some(x=>x.className.endsWith('Script')))throw Error(type)
 console.log(name,instances.length)
 writeFileSync('examples/'+name+'.rbxlx',data)
}
