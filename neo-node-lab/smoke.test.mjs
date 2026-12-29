import test from 'node:test'
import assert from 'node:assert/strict'
import {lab} from './server.mjs'
test('preview stays isolated',async t=>{
  const s=lab()
  await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve))
  t.after(()=>s.close())
  const url='http://127.0.0.1:'+s.address().port
  const data=await (await fetch(url+'/health')).json()
  assert.equal(data.dispatch,false)
  assert.equal(data.relayConnected,false)
  assert.equal(data.mode,'synthetic')
  assert.equal((await fetch(url+'/dispatch',{method:'POST'})).status,404)
})
