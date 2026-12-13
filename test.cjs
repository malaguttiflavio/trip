const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict');
const source=fs.readFileSync('app.js','utf8');
const storage=new Map([['tripRepo','fixture/private-trip'],['tripToken','fake']]); 
let priv=false, writes=0, contents=0, net=true, conflict=true;
const today = new Date(Date.now()+172800000).toISOString().slice(0,10);
let doc = {title:'Example itinerary',items:[
 {id:'booked',date:today,time:'18:00',title:'Booked rail',group:'plan',kind:'ground',status:'booked'},
 {id:'choice',date:today,time:'09:00',title:'Possible coach',group:'plan',kind:'option',status:'option'},
 {id:'task',title:'Download ticket',group:'todo',kind:'task',status:'todo'}
]};
const response=(status,j)=>({status,ok:status<300,json:async()=>j});
function start(){
 const nodes = {}, timers = new Map(), handlers = {};
 let n=0;
 const node=key=>nodes[key]??={textContent:'',innerHTML:'',hidden:true,addEventListener:(e,h)=>handlers[key+':'+e]=h};
 const c=vm.createContext({
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  document:{querySelector:node,querySelectorAll:()=>[],addEventListener:(e,h)=>handlers[e]=h},
  location:{hash:''},navigator:{},TextDecoder,TextEncoder,atob,btoa,
  addEventListener:(e,h)=>handlers[e]=h,setInterval:()=>{},
  setTimeout:f=>{timers.set(++n,f);return n},clearTimeout:id=>timers.delete(id),
  fetch:async(url,opt)=>{
   if(!net) throw new Error('Offline');
   if(!url.includes('/contents/'))return response(200,{private:priv,visibility:priv?'private':'public'});
   contents++;
   if(opt.method!=='PUT')return response(200,{sha:'abc',content:Buffer.from(JSON.stringify(doc)).toString('base64')});
   if(conflict){conflict=false;doc.items.find(x=>x.id==='task').detail='Updated independently';return response(409,{});}
   writes++;
   doc=JSON.parse(Buffer.from(JSON.parse(opt.body).content,'base64'));
   return response(200,{content:{sha:'xyz'}});
  }
 });
 vm.runInContext(source,c);
 return {node,handlers,timers};
}
const tick=()=>new Promise(setImmediate);
(async()=>{
 let app=start();
 await tick();
 assert.match(app.node('#status').textContent,/make the data repo private/);
 assert.equal(contents,0);
 priv=true;
 await app.handlers.online();
 assert.match(app.node('#timeline').innerHTML,/Route options · not booked.*Possible coach/s);
 assert.match(app.node('#timeline').innerHTML,/Day 1.*Booked rail/s);
 assert.doesNotMatch(app.node('#plan').innerHTML,/Booked rail/);
 assert.match(app.node('#next').innerHTML,/Booked rail/);
 net=false;
 app.handlers.change({target:{closest:()=>({dataset:{tick:'task'},checked:true})}});
 await app.handlers.online();
 assert.equal(JSON.parse(storage.get('tripPending')).ops.length,1);
 app=start();
 await tick();
 assert.match(app.node('#todo').innerHTML,/data-tick="task" checked/);
 assert.equal(writes,0);
 net=true;
 await app.handlers.online();
 assert.equal(JSON.parse(storage.get('tripPending')).ops.length,0);
 assert.equal(writes,1);
 assert.equal(doc.items.find(x=>x.id==='task').status,'done');
 assert.equal(doc.items.find(x=>x.id==='task').detail,'Updated independently');
 console.log('PASS app: privacy gate, rendering, timeline tab, booked countdown, offline queue across sessions, GitHub conflict retry');
})().catch(e=>{console.error(e);process.exitCode=1;});
