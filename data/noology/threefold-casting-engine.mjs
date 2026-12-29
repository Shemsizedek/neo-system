// Gate 062: portable review-only engine; no network or persistence.
export const spreads=Object.freeze({one:["Direct message"],future:["Future","Present","Past"],action:["New Situation","Action","Situation"],challenge:["Best Outcome","Challenge","Present Now"],life:["Past","Present Now","Future","Foundation","Challenge"],incarnation:["Birth & Childhood","Present","Present Future","Past Incarnation","Future Incarnation"]});
export function createOracle(primary,registry,randomIndex){
 if(primary.length!==25||registry.power.length!==17||registry.tree.length!==14)throw Error("Invalid registry counts");
 if(typeof randomIndex!=="function")throw Error("Random source required");
 function cast({spread="one",edition="book",powerId=null,treeId=null}={}){
 if(!Object.hasOwn(spreads,spread)||!["book","temple"].includes(edition))throw Error("Invalid convention");
 const power=powerId===null?null:registry.power.find(x=>x.id===powerId);
 const plane=treeId===null?null:registry.tree.find(x=>x.id===treeId);
 if(power===undefined||plane===undefined)throw Error("Unknown overlay");
 function index(n){const i=randomIndex(n);if(!Number.isInteger(i)||i<0||i>=n)throw Error("Invalid random index");return i}
 const pool=[...primary];
 const guidance=spreads[spread].map(position=>{
 const rune=pool.splice(index(pool.length),1)[0];
 const invariant=rune.book_reading_rule==="invariant_in_book"&&!(edition==="temple"&&rune.name==="Batul");
 const orientation=invariant?"invariant":index(2)===0?"upright":"reversed";
 return {position,rune,orientation,meaning:orientation==="reversed"?(edition==="temple"&&rune.name==="Batul"?"Villain":rune.reversed_meaning??null):rune.upright_meaning,reviewRequired:orientation==="reversed"&&!(edition==="temple"&&rune.name==="Batul")&&!rune.reversed_meaning};
 });
 return {edition,spread,guidance,force:power,plane,interpretivePrecedence:power?"force":"guidance",status:"REVIEW_ONLY"};
 }
 return {cast};
}
export function secureRandomIndex(n){if(!Number.isSafeInteger(n)||n<1||n>4294967296)throw Error("Invalid range");const a=new Uint32Array(1),limit=4294967296-(4294967296%n);do{globalThis.crypto.getRandomValues(a)}while(a[0]>=limit);return a[0]%n}
