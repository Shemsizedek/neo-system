import test from 'node:test'
import assert from 'node:assert/strict'
import {lab} from './server.mjs'
async function sample(){
 const s=lab()
 await new Promise((resolve,reject)=>s.once('error',reject).listen(0,'127.0.0.1',resolve))
 try {
  const read=async()=> (await (await fetch('http://127.0.0.1:'+s.address().port+'/health')).json()).boot
  const id=await read()
  assert.ok(id)
  assert.equal(await read(),id)
  return id
 } finally {await new Promise(resolve=>s.close(resolve))}
}
test('distinct instances and stable boot IDs',async()=>{
 const [a,b]=await Promise.all([sample(),sample()])
 const c=await sample()
 assert.equal(new Set([a,b,c]).size,3)
})
