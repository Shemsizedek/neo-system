import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
const html=readFileSync(new URL('../../public/neo-careers/exchange/index.html',import.meta.url),'utf8')
test('preview has no application form and clearly labels examples',()=>{
  assert.match(html,/Demonstration only/)
  assert.match(html,/noindex,nofollow/)
  assert.doesNotMatch(html,/<form\b/i)
  for(const name of ['NEO Houses','NEO Holy Stewards','NEO Developments']) assert.ok(html.includes(name))
})
test('search and mode filters intersect, including empty results',()=>{
  const listeners={}
  const query={value:'',addEventListener:(e,fn)=>listeners.query=fn}
  const mode={value:'all',addEventListener:(e,fn)=>listeners.mode=fn}
  const count={textContent:''}
  const cards=[{dataset:{mode:'digital'},textContent:'Hosting'},{dataset:{mode:'physical'},textContent:'Construction'}]
  const document={getElementById:id=>({query,mode,count})[id],querySelectorAll:()=>cards}
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{document})
  assert.equal(count.textContent,'2 example categories shown')
  query.value='HOST';listeners.query();assert.equal(cards[0].hidden,false);assert.equal(cards[1].hidden,true)
  mode.value='physical';listeners.mode();assert.equal(count.textContent,'0 example categories shown')
  query.value='';listeners.query();assert.equal(cards[1].hidden,false)
})
