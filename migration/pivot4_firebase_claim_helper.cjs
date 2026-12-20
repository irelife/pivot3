'use strict';
// PIVOT4 only: explicit Firebase UIDs, dry run by default. No credentials in repo.
// Run in a trusted Firebase Admin SDK environment, never in the browser.
const PROJECT = 'pivot-3e851';
async function prepareClaims(auth, uids, apply = false) {
  if (!Array.isArray(uids) || !uids.length ||
      uids.some(x => typeof x !== 'string' || !x.trim() || x.length > 128) ||
      new Set(uids).size !== uids.length) throw new Error('EXPLICIT_UNIQUE_UIDS_REQUIRED');
  const plan = [];
  // Validate all selected accounts before performing any change.
  for (const uid of uids) {
    const user = await auth.getUser(uid);
    if (user.uid !== uid || user.disabled || !user.providerData?.length)
      throw new Error('UNSUITABLE_ACCOUNT');
    const existing = user.customClaims || {};
    if (existing.role && existing.role !== 'authenticated')
      throw new Error('EXISTING_ROLE_CONFLICT');
    plan.push({uid, before: existing, changed: existing.role !== 'authenticated'});
  }
  if (!apply) return {dryRun: true, count: plan.length, changes: plan.filter(p=>p.changed).length};
  let changes=0;
  for (const p of plan) {
    // Recheck just before mutation to avoid overwriting unrelated custom claims.
    const current=await auth.getUser(p.uid);
    if(current.disabled || JSON.stringify(current.customClaims||{})!==JSON.stringify(p.before))
      throw new Error('ACCOUNT_CHANGED_RECHECK_REQUIRED');
    if(p.changed) {
      await auth.setCustomUserClaims(p.uid,{...p.before,role:'authenticated'});
      const check=await auth.getUser(p.uid);
      if(check.customClaims?.role!=='authenticated') throw new Error('CLAIM_VERIFY_FAILED');
      changes++;
    }
  }
  return {dryRun:false,count:plan.length,changes};
}
module.exports={prepareClaims,PROJECT};
if (require.main===module) {
 const assert=require('node:assert/strict');
 (async()=>{
  const users = {good:{uid:'good',providerData:[{providerId:'password'}],customClaims:{existing:true}},
   blocked:{uid:'blocked',disabled:true,providerData:[{}]}, privileged:{uid:'privileged',providerData:[{}],customClaims:{role:'admin'}}};
  let writes=0;
  const mock={getUser:async uid=>structuredClone(users[uid]),setCustomUserClaims:async(uid,c)=>{writes++;users[uid].customClaims=c;}};
  assert.deepEqual(await prepareClaims(mock,['good']),{dryRun:true,count:1,changes:1});
  assert.equal(writes,0);
  await assert.rejects(prepareClaims(mock,['good','blocked'],true),/UNSUITABLE/);
  await assert.rejects(prepareClaims(mock,['privileged'],true),/CONFLICT/);
  assert.equal(writes,0);
  assert.deepEqual(await prepareClaims(mock,['good'],true),{dryRun:false,count:1,changes:1});
  assert.deepEqual(users.good.customClaims,{existing:true,role:'authenticated'});
  assert.equal((await prepareClaims(mock,['good'],true)).changes,0);
  console.log('PIVOT4 Firebase claim helper tests passed');
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
