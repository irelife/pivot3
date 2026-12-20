'use strict';
// PIVOT4 client-side contract for the future Supabase API.
// No network configuration or credentials: transport is injected only after live access is verified.
function clone(x){return structuredClone(x)}
function stable(x){if(Array.isArray(x))return x.map(stable);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));return x;}
function equal(a,b){return JSON.stringify(stable(a))===JSON.stringify(stable(b));}
function validRow(r){return !!r && typeof r.path==='string' && r.path.startsWith('pivot4/') &&
  Number.isSafeInteger(r.revision) && r.revision>0 && r.payload && typeof r.payload==='object' && !Array.isArray(r.payload)}
function createSyncSession(transport){
 const rows=new Map(), drafts=new Map();
 let ready=false, reading=false, saving=false, conflict=false;
 async function refresh(){
  if(reading||saving||drafts.size) throw Error('UNSAVED_EDITS_RETAINED');
  reading=true;ready=false;
  try{
   const response=await transport.read();
   if(response?.source!=='supabase'||response?.verified!==true||response?.mode!=='live'||!Array.isArray(response.rows)||!response.rows.length)
     throw Error('AUTHORITATIVE_SOURCE_UNVERIFIED');
   const next=new Map();
   for(const row of response.rows){
    if(!validRow(row)||next.has(row.path)) throw Error('INVALID_SNAPSHOT');
    const old=rows.get(row.path);
    if(old && (row.revision<old.revision || (row.revision===old.revision && !equal(row.payload,old.payload))))
      throw Error('STALE_OR_INCONSISTENT_SOURCE');
    next.set(row.path,clone(row));
   }
   // Missing records require a tombstone, not disappearance.
   for(const path of rows.keys()) if(!next.has(path)) throw Error('MISSING_RECORD_WITHOUT_TOMBSTONE');
   rows.clear();for(const [k,v] of next) rows.set(k,v);ready=true;conflict=false;
   return {count:rows.size};
  }finally{reading=false}
 }
 function edit(path,payload){
  if(!ready||reading||saving||conflict||!rows.has(path)) throw Error('EDIT_REQUIRES_FRESH_SOURCE');
  if(!payload||typeof payload!=='object'||Array.isArray(payload)) throw Error('INVALID_EDIT');
  const row=rows.get(path);
  if(row.archived===true) throw Error('ARCHIVED_RECORD');
  drafts.set(path,{path,expectedRevision:row.revision,payload:clone(payload)});
 }
 async function save(requestId){
  if(!ready||reading||saving||conflict||!drafts.size||!requestId) throw Error('SAVE_NOT_READY');
  saving=true;
  try{
   const pending=[...drafts.values()].map(clone);
   const r=await transport.save({requestId,changes:pending});
   if(r?.source!=='supabase'||r?.verified!==true||r?.requestId!==requestId||!Array.isArray(r.rows)||r.rows.length!==pending.length)
     throw Error('SAVE_UNCONFIRMED');
   const updates=new Map();
   for(const row of r.rows){
    const submitted=drafts.get(row.path);
    if(!validRow(row)||!submitted||updates.has(row.path)||row.revision!==submitted.expectedRevision+1 ||
        !equal(row.payload,submitted.payload))throw Error('SAVE_RESULT_MISMATCH');
    updates.set(row.path,clone(row));
   }
   for(const [k,v] of updates)rows.set(k,v);
   drafts.clear();
   return {saved:updates.size};
  }catch(e){conflict=true;ready=false;throw e}finally{saving=false}
 }
 function discardDrafts(){if(reading||saving)throw Error('OPERATION_IN_PROGRESS');drafts.clear();ready=false;}
 return {refresh,edit,save,discardDrafts,get(path){return clone(rows.get(path))},pending(){return [...drafts.values()].map(clone)},status(){return {ready,conflict,pending:drafts.size}}};
}
module.exports={createSyncSession};
if(require.main===module){
 const assert=require('node:assert/strict');
 (async()=>{
  const path='pivot4/data/buildings/synthetic';let server={path,revision:1,payload:{name:'Nostalgia',status:'借'}};
  const transport={read:async()=>({source:'supabase',verified:true,mode:'live',rows:[clone(server)]}),save:async({requestId,changes})=>{
    const c=changes[0];if(c.expectedRevision!==server.revision)throw Error('STALE_REVISION');
    server={path,revision:server.revision+1,payload:clone(c.payload)};
    return {source:'supabase',verified:true,requestId,rows:[clone(server)]};
  }};
  const pc=createSyncSession(transport),mobile=createSyncSession(transport);
  await pc.refresh();await mobile.refresh();
  pc.edit(path,{name:'Nostalgia',status:'借',marker:'new'});await pc.save('pc1');
  mobile.edit(path,{name:'Old name',status:'空'});
  await assert.rejects(mobile.save('m1'),/STALE_REVISION/);
  assert.equal(server.payload.name,'Nostalgia');assert.equal(server.payload.status,'借');
  assert.equal(mobile.pending().length,1);assert.equal(mobile.status().conflict,true);
  await assert.rejects(mobile.refresh(),/UNSAVED_EDITS_RETAINED/);
  mobile.discardDrafts();await mobile.refresh();assert.deepEqual(mobile.get(path),pc.get(path));
  const offline=createSyncSession({read:async()=>({source:'local',verified:false,rows:[server]})});
  await assert.rejects(offline.refresh(),/UNVERIFIED/);assert.throws(()=>offline.edit(path,{}),/FRESH_SOURCE/);
  console.log('PIVOT4 simulated PC/mobile sync contract tests passed');
 })().catch(e=>{console.error(e);process.exitCode=1});
}