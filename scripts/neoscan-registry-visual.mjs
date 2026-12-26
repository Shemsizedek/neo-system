import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.NEO_PLAYWRIGHT_MODULE||'playwright');
const root=resolve('apps/neoscan/web');
const fixture={
 'https://tokenscan.io/api/asset/NOMNI':{asset:'NOMNI',asset_id:6195210,issuer:'1NySA74g62Mr28Unp4uCxwtQv9FkD7AVpk',owner:'18FyntJG9hdXYvanm67mGgbyo1P7adckvg',supply:900000000,locked:true,divisible:false,description:'https://crown.holytemples.org/assets/NOMNI/tokenscan.json',projects:[]},
 'https://crown.holytemples.org/assets/NOMNI/tokenscan.json':{asset:'NOMNI',project:'NEO Crown Chain Project'},
 'https://explorer.xchain.io/BTC/api/token/NOMNI':{info:{coin:'BTC',tick:'NOMNI',tick_id:76954,owner:'18FyntJG9hdXYvanm67mGgbyo1P7adckvg',decimals:0},supply:{current:'0',max:'0'},registry:null,projects:[]}
};
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    const file=resolve(root,name);
    if(!file.startsWith(root+sep)){res.writeHead(404);return res.end();}
    const body=await readFile(file);
    res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const local='http://127.0.0.1:'+server.address().port;
const output=resolve('registry-visual-artifacts');await mkdir(output,{recursive:true});
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const [name,width,height] of [['desktop',1440,900],['mobile',390,844]]){
    const page=await browser.newPage({viewport:{width,height}});
    let unavailable=false;
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(url.startsWith(local+'/'))return route.continue();
      if(!Object.hasOwn(fixture,url))return route.abort();
      assert.equal(route.request().method(),'GET');
      return route.fulfill({status:unavailable?503:200,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'},body:JSON.stringify(fixture[url])});
    });
    await page.goto(local+'/',{waitUntil:'domcontentloaded'});
    const panel=page.locator('#nomniRegistry');
    await page.locator('#registryCpSupply').filter({hasText:'900,000,000'}).waitFor();
    assert.equal(await page.locator('#registryXcSupply').textContent(),'0');
    assert.match(await page.locator('#registryTokenScan').textContent(),/No project reported/);
    assert.match(await page.locator('#registryOwners').textContent(),/match/);
    const metrics=await panel.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,columns:getComputedStyle(el.querySelector('.registry-grid')).gridTemplateColumns.split(' ').length}));
    assert.ok(metrics.scroll<=metrics.width+1,'Panel overflow');
    assert.equal(metrics.columns,name==='mobile'?1:2);
    await panel.screenshot({path:resolve(output,name+'.png')});
    unavailable=true;
    await page.locator('#registryRefresh').click();
    await page.locator('#registryCpSupply').filter({hasText:'Unavailable'}).waitFor();
    assert.equal(await page.locator('#registryXcSupply').textContent(),'Unavailable');
    await panel.screenshot({path:resolve(output,name+'-unavailable.png')});
    console.log(name,'PASS',metrics);
    await page.close();
  }
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
