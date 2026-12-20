'use strict';
// Offline compatibility adapter only. It must never be wired to production load/save.
// The private database bundle is a historical snapshot, not live availability.
function isObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function fail(code) { throw new Error(code); }
function omit(obj, keys) {
  const out = Object.create(null);
  for (const [k,v] of Object.entries(obj)) if (!keys.has(k)) out[k]=v;
  return out;
}
function compareSpots(x,y) {
  const nx=parseFloat(x.no), ny=parseFloat(y.no);
  const bx=!Number.isNaN(nx), by=!Number.isNaN(ny);
  if(bx && by && nx!==ny) return nx-ny;
  if(bx!==by) return bx?-1:1;
  return String(x.no||'').localeCompare(String(y.no||''));
}
function buildPreview(bundle, expected) {
  if (!isObject(bundle) || bundle.counts_match!==true || bundle.ready_for_production!==false ||
      bundle.run_id!==expected.runId || !Number.isFinite(Date.parse(bundle.source_read_time))) fail('UNVERIFIED_SNAPSHOT');
  if (!isObject(bundle.buildings) || !isObject(bundle.contracts) || !isObject(bundle.owners) ||
      !Array.isArray(bundle.owners.list) || !Array.isArray(bundle.review_slots)) fail('INCOMPLETE_SNAPSHOT');
  const buildings=Object.create(null), contracts=Object.create(null);
  const buildingRevisions=Object.create(null), contractRevisions=Object.create(null);
  const holds=new Map();
  for(const h of bundle.review_slots) {
    if (!isObject(h) || typeof h.property_id!=='string' || typeof h.slot_no!=='string' || !['HOLD_STATUS_UNMAPPED','HOLD_OCCUPANCY_MARKERS'].includes(h.readiness)) fail('INVALID_HOLD');
    const k=JSON.stringify([h.property_id,h.slot_no]);
    if(holds.has(k)) fail('DUPLICATE_HOLD');
    holds.set(k,h.readiness);
  }
  let slots=0, matchedHolds=0, unverified=0;
  for(const [id,d] of Object.entries(bundle.buildings)) {
    if(!isObject(d)||!Number.isSafeInteger(d.rev)||d.rev<0||!isObject(d.spots)) fail('INVALID_BUILDING');
    buildingRevisions[id]=d.rev;
    const b=omit(d,new Set(['rev','updatedAt','updatedBy','migratedAt','spots']));
    b.spots=Object.entries(d.spots).map(([no,s])=>{
      if(!isObject(s)) fail('INVALID_SLOT');
      slots++;
      const held=holds.has(JSON.stringify([id,no]));
      if(held) matchedHolds++;
      const out=structuredClone(s);
      // Never present a snapshot vacancy as usable. Unknown status is also held.
      if(held || !['借','予','解'].includes(s.status)) {
        out.migrationOriginalStatus=s.status ?? null;
        out.status='要確認';
        unverified++;
      }
      return out;
    }).sort(compareSpots);
    buildings[id]=b;
  }
  for(const [id,d] of Object.entries(bundle.contracts)) {
    if(!isObject(d)||!Number.isSafeInteger(d.rev)||d.rev<0) fail('INVALID_CONTRACT');
    contractRevisions[id]=d.rev;
    contracts[id]=omit(d,new Set(['rev','updatedAt2','updatedBy2']));
  }
  if(Object.keys(buildings).length!==expected.buildings || Object.keys(contracts).length!==expected.contracts ||
     slots!==expected.slots || matchedHolds!==holds.size || holds.size!==expected.holds) fail('COUNT_MISMATCH');
  // Never pass this payload to legacy UI as live. Every vacancy is explicitly unverified.
  return {mode:'migration-preview-only',productionReady:false,sourceReadTime:bundle.source_read_time,
    buildings,contracts,owners:structuredClone(bundle.owners.list),buildingRevisions,contractRevisions,
    holds:structuredClone(bundle.review_slots),unverifiedSlots:unverified,liveVacancies:[]};
}
module.exports={buildPreview};
if(require.main===module){
 const assert=require('node:assert/strict');
 const input={run_id:'test',source_read_time:'2026-12-21T00:00:00+09:00',counts_match:true,ready_for_production:false,
  buildings:{A:{name:'Synthetic',rev:4,spots:{'3':{no:'3',status:'空',user:'synthetic'},'1':{no:'1',status:'借'}}}},
  contracts:{X:{rev:2,stage:'test'}},owners:{list:[]},review_slots:[{property_id:'A',slot_no:'3',readiness:'HOLD_OCCUPANCY_MARKERS'}]};
 const expect={runId:'test',buildings:1,contracts:1,slots:2,holds:1};
 const r=buildPreview(input,expect);
 assert.equal(r.productionReady,false); assert.deepEqual(r.liveVacancies,[]); assert.equal(r.buildings.A.spots[0].no,'1');
 assert.equal(r.buildingRevisions.A,4); assert.equal(r.contractRevisions.X,2); assert.equal(r.holds.length,1);
 assert.equal(r.buildings.A.spots[1].status,'要確認'); assert.equal(r.unverifiedSlots,1); assert.equal(r.buildings.A.spots[0].status,'借');
 assert.throws(()=>buildPreview({...input,ready_for_production:true},expect),/UNVERIFIED/);
 assert.throws(()=>buildPreview({...input,counts_match:false},expect),/UNVERIFIED/);
 assert.throws(()=>buildPreview({...input,owners:null},expect),/INCOMPLETE/);
 assert.throws(()=>buildPreview(input,{...expect,slots:3}),/COUNT_MISMATCH/);
 assert.throws(()=>buildPreview({...input,review_slots:[{property_id:'A',slot_no:'8',readiness:'HOLD_STATUS_UNMAPPED'}]},expect),/COUNT_MISMATCH/);
 console.log('PIVOT4 preview tests passed');
}
