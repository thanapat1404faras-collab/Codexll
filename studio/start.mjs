import {bridge,host} from './bridge.mjs'
import {execFile} from 'node:child_process'
const url='http://'+host+'/'
const server=bridge()
server.on('error',e=>{
 console.error('Aetherforge server unavailable:',e.code)
 process.exitCode=1
})
server.listen(4320,'127.0.0.1',()=>{
 console.log(url)
 if(process.platform==='win32')execFile('explorer.exe',[url],{windowsHide:true},()=>{})
})
