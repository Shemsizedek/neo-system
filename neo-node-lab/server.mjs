import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export function lab() {
  const boot = randomUUID()
  return createServer((req,res)=>{
    if(req.method !== 'GET' || !['/', '/health'].includes(req.url)){
      res.writeHead(404).end()
      return
    }
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
    res.end(JSON.stringify({mode:'synthetic',boot,uptimeSeconds:Math.floor(process.uptime()),relayConnected:false,dispatch:false}))
  })
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  lab().listen(3000,'127.0.0.1',()=>console.log('http://127.0.0.1:3000/health'))
