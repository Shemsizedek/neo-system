// Offline USAJOBS fixture normalization. Never fetches or publishes listings.
export const sourcePolicy=Object.freeze({usajobs:'credential-and-terms-review-required',adzuna:'commercial-license-required',dailyLabor:'provider-agreement-required'})
const str=(x,n)=>typeof x==='string'&&x.trim()&&x.length<=n
export function normalizeUSAJobsFixture(item,{retrievedAt,now=Date.now()}={}) {
 const d=item?.MatchedObjectDescriptor
 const id=String(item?.MatchedObjectId??'')
 if(!/^[0-9]{1,30}$/.test(id)||!str(d?.PositionTitle,200)||!str(d?.OrganizationName,200))throw new Error('invalid source record')
 const fetched=Date.parse(retrievedAt), close=Date.parse(d.ApplicationCloseDate), open=Date.parse(d.PublicationStartDate)
 if(![fetched,close,open,now].every(Number.isFinite)||fetched>now||open>now||close<=now||now-fetched>=86400000)throw new Error('stale or inactive source record')
 const url=new URL(d.PositionURI)
 if(url.protocol!=='https:'||!['www.usajobs.gov','usajobs.gov'].includes(url.hostname)||url.username||url.password||url.port||!/^\/job\/[0-9]+\/?$/.test(url.pathname))throw new Error('untrusted announcement URL')
 const locations=d.PositionLocation?.map(x=>x.LocationName)
 if(!Array.isArray(locations)||!locations.length||locations.length>100||!locations.every(x=>str(x,200)))throw new Error('invalid locations')
 return Object.freeze({id:'usajobs:'+id,source:'USAJOBS',sourceId:id,title:d.PositionTitle,employer:d.OrganizationName,locations:Object.freeze(locations),officialUrl:url.origin+url.pathname,retrievedAt:new Date(fetched).toISOString(),expiresAt:new Date(Math.min(close,fetched+86400000)).toISOString(),fixture:true,publishable:false,workAuthorized:false})
}
export function visibleFixtures(records,now=Date.now()){
 return records.filter(x=>x.fixture===true&&x.publishable===false&&Date.parse(x.expiresAt)>now)
}
