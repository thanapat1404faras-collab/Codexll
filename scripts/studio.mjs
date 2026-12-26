import {stripTypeScriptTypes} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
const read=path=>readFileSync(path,'utf8')
let html=read('studio/index.html').replace('DATAFONT','data:font/woff2;base64,'+readFileSync('src/app/fonts/ibm-plex-sans-thai-thai-500.woff2').toString('base64'))
let script='const core={};const importer='+JSON.stringify(read('studio/import.luau'))+';\n'
for(const name of ['maps','rbxmx','robloxXml','robloxBinary','blender']){
 const js=stripTypeScriptTypes(read('src/lib/'+name+'.ts')).replace(/import .*from "fzstd";/,'const decompressFzstd=fzstd.decompress;')
 const names=Array.from(js.matchAll(/export (?:function|const) (\w+)/g),m=>m[1])
 script+=';(()=>{'+js.replace(/export (function|const) /g,'$1 ')+'\nObject.assign(core,{'+names.join(',')+'})})();\n'
}
script+=read('studio/world.mjs').replace('export function','function')+'\n'+read('studio/app.js')+'\n'+read('studio/preview.js')+'\napply(theme,localPlan(brief.value))'
new Function(script)
html+='\n<script>/*'+read('node_modules/fzstd/LICENSE')+'*/\n'+read('node_modules/fzstd/umd/index.js')+'</script>\n<script>'+script.replace(/<\/script/gi,'<\\/script')+'</script></html>'
writeFileSync('public/Aetherforge.html',html)

writeFileSync('studio/AetherforgeLink.lua',read('studio/import.luau')+'\n'+read('studio/plugin.luau'))
