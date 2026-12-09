/* ★★ 名前のない端末（2026/12/09 イロハ・PR57）
 *   ① 名前がなくても、ふつうの保存は止まらない（名前なし-… を自動でつける）
 *   ② 名前がなくても、古い中身からの保存はちゃんと止まる（ア20 の本体）
 *   ③ 自動でつけた名前の端末は、履歴に「つけた時刻と画面」が残る
 */
const fs=require('fs');
const {chromium}=(function(){ try{ return require('playwright'); }
                              catch(e){ return require('playwright-core'); } })();
const DIR = require('path').resolve(process.argv[2] || require('path').join(__dirname, '..'));
let FAKE=eval(fs.readFileSync(__dirname+'/tquota.cjs','utf8').match(/const FAKE = (`[\s\S]*?`);\n/)[1]);
FAKE = FAKE.replace('var DB = { docs:{} };', [
  "var _raw=(function(){ try{ return JSON.parse(sessionStorage.getItem('__fakedb')||'{}'); }catch(e){ return {}; } })();",
  "var _save=function(){ try{ sessionStorage.setItem('__fakedb', JSON.stringify(_raw)); }catch(e){} };",
  "var DB = { docs: new Proxy(_raw, { set:function(t,k,v){ t[k]=v; _save(); return true; },",
  "  deleteProperty:function(t,k){ delete t[k]; _save(); return true; } }) };"].join('\n'));

let P=0,F=0; const ok=(n,c,x)=>{ if(c){P++;console.log('  ✅ '+n);} else {F++;console.log('  ❌ '+n+(x!==undefined?('  → '+JSON.stringify(x)):''));} };

(async()=>{
 const b=await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
 const pg=await b.newPage({viewport:{width:1200,height:900}});
 const dlg=[]; pg.on('dialog',d=>{ dlg.push(d.message().slice(0,90).replace(/\n/g,' ')); d.accept(); });
 const logs=[]; pg.on('console',m=>logs.push(String(m.text()).slice(0,150)));
 const errs=[]; pg.on('pageerror',e=>errs.push(e.message.slice(0,160)));

 /* 控えのスプレッドシート（GAS）は、消す前の6件を返しつづけます。
    実際の運用でも、控えは すぐには直りません。              */
 const SHEET={ buildings:{}, contracts:{}, owners:[] };
 for(let i=1;i<=6;i++){
   SHEET.contracts['c'+i]={ id:'c'+i, property:'物件'+i, room:'10'+i,
                            contractor:'契約者'+i, status:'申込' };
 }
 /* にせ GAS。本物と同じように、deleteContract で行を消し、
    saveContractsOnly で表を作り直します。
    （ここを「何もしない」にすると、消したあと控えから戻ってきます。
      それは検査の作りの話で、本物の動きではありません）        */
 const gasSeen = [];
 await pg.route('**://**', r=>{ const u=r.request().url();
   if(u.startsWith('file://')) return r.continue();
   if(u.indexOf('example.invalid')>=0){
     let body={};
     try{ body = JSON.parse(r.request().postData()||'{}'); }catch(e){ body={}; }
     const act = body && body.action;
     if(act) gasSeen.push(act);
     if(act==='deleteContract' && body.id){ delete SHEET.contracts[body.id]; }
     if(act==='saveContractsOnly' && body.payload && body.payload.contracts){
       SHEET.contracts = JSON.parse(JSON.stringify(body.payload.contracts));
     }
     return r.fulfill({status:200,contentType:'application/json',
       body:JSON.stringify({ok:true,version:'t',payload:SHEET})});
   }
   return r.fulfill({status:200,contentType:'application/javascript',body:'/* stub */'}); });

 await pg.addInitScript(FAKE);
 /* ★ PIVOT4 の画面を開きます（PIVOT3 ではありません） */
 await pg.goto('file://'+DIR+'/pivot4/index.html'); await pg.waitForTimeout(1200);
 const pre = await pg.evaluate(()=>(typeof insPrefix==='function'?insPrefix():'pivot_'));
 ok('★ PIVOT4 の画面を開いている（pivot4_）', pre === 'pivot4_', pre);

 await pg.evaluate((g)=>{ localStorage.setItem((typeof insPrefix==='function'?insPrefix():'pivot_')+'cloud_url', g); },
                   'https://example.invalid/gas');

 const CT = pre.replace(/_+$/,'') + '/data/contracts';
 const LS = pre + 'contract_kanban_v2';

 /* ★ 物件があるときと、無いときで分けて試します（PV_BLD=1 で物件あり） */
 const WITH_BLD = process.env.PV_BLD === '1';
 const BP = pre.replace(/_+$/,'') + '/data/buildings';
 if(WITH_BLD){
   SHEET.buildings = { b1:{ id:'b1', name:'物件A', addr:'岡山県岡山市北区1-1', spots:{} } };
 }
 console.log('   物件：' + (WITH_BLD ? 'あり（1件）' : 'なし（0件）'));

 /* ★ にせクラウドの中身は sessionStorage に控えます。
      その控えは、画面を読み込んだときに1回だけ読み出されます。
      ですから「入れてから読み込み直す」と、混んでいるときに
      前の画面の書き込みと新しい画面の読み出しがぶつかり、
      入れたはずの6件が消えることがあります（2026/11/20）。
      読み込み直したあとに入れて、そのまま取り込ませます。     */
 await pg.reload(); await pg.waitForTimeout(3000);
 await pg.evaluate((a)=>{
   if(a[2]){
     window.__seed(a[1],'b1',{ id:'b1', name:'物件A', addr:'岡山県岡山市北区1-1',
       spots:{}, rev:1, updatedAt:'2026-11-01T00:00:00.000Z', updatedBy:'x' });
   }
   for(var i=1;i<=6;i++){
     window.__seed(a[0],'c'+i,{ id:'c'+i, property:'物件'+i, room:'10'+i,
       contractor:'契約者'+i, status:'申込', rev:1, updatedAt2:'2026-11-01T00:00:00.000Z' });
   }
 }, [CT, BP, WITH_BLD]);
 await pg.evaluate(()=>{ try{ window.forcePullLatest(); }catch(e){} });
 await pg.waitForTimeout(Number(process.env.PV_WAIT||7000));

 const nLocal = ()=>pg.evaluate((k)=>{ try{ return Object.keys(JSON.parse(localStorage.getItem(k)||'{}')).length; }catch(e){ return -1; } }, LS);
 const hasLocal = (id)=>pg.evaluate((a)=>{ try{ return !!JSON.parse(localStorage.getItem(a[0])||'{}')[a[1]]; }catch(e){ return false; } }, [LS,id]);
 const hasCloud = (id)=>pg.evaluate((a)=>{ try{ return !!JSON.parse(sessionStorage.getItem('__fakedb')||'{}')[a[0]+'/'+a[1]]; }catch(e){ return false; } }, [CT,id]);

 console.log('\n❶ 下ごしらえ');
 ok('★ 手元に契約6件', (await nLocal())===6, await nLocal());
 const cloudKeys = ()=>pg.evaluate(()=>{ try{ return Object.keys(JSON.parse(sessionStorage.getItem('__fakedb')||'{}')); }catch(e){ return ['よめません']; } });
 ok('★ クラウドにも c3 がある', (await hasCloud('c3'))===true, await cloudKeys());

 const ctCloud = (id)=>pg.evaluate((a)=>{ try{ return JSON.parse(sessionStorage.getItem('__fakedb')||'{}')[a[0]+'/'+a[1]] || null; }catch(e){ return null; } }, [CT,id]);
 const editLocal = (id, f, v)=>pg.evaluate((a)=>{ var m={}; try{ m=JSON.parse(localStorage.getItem(a[0])||'{}'); }catch(e){} if(m[a[1]]) m[a[1]][a[2]]=a[3]; localStorage.setItem(a[0], JSON.stringify(m)); }, [LS,id,f,v]);
 const push = async()=>{ await pg.evaluate(()=>{ try{ if(typeof window.__pushNow==='function') window.__pushNow(); }catch(e){} }); await pg.waitForTimeout(6000); };

 console.log('\n❷ ★ 名前なしで、ふつうに直して保存する');
 ok('★ はじめは端末の名前がない', !(await pg.evaluate((p)=>localStorage.getItem(p+'device_name'), pre)));
 await editLocal('c1', 'contractor', '契約者1（直した）');
 await push();
 const c1 = await ctCloud('c1');
 ok('★★ 名前がなくても保存された（クラウドの c1 が直った）', !!c1 && c1.contractor==='契約者1（直した）', c1 && c1.contractor);
 const nm = await pg.evaluate((p)=>localStorage.getItem(p+'device_name')||'', pre);
 ok('★★ 「名前なし-月日-PC-xxxx」が自動でついた', /^名前なし-\d{4}-(PC|スマホ)-[0-9a-z]{1,4}$/.test(nm), nm);
 ok('★ クラウドの c1 に、その名前が残った', !!c1 && c1.updatedBy2===nm, c1 && c1.updatedBy2);
 const logs2 = await pg.evaluate(()=>{ try{ var d=JSON.parse(sessionStorage.getItem('__fakedb')||'{}'); return Object.keys(d).filter(k=>/\/logs\/history\//.test(k)).map(k=>d[k]); }catch(e){ return []; } });
 const mine = logs2.filter(x=>x && x.by===nm);
 ok('★★ 履歴に、つけた時刻と画面が残った', mine.length>0 && mine.every(x=>x.dev && x.dev.name===nm && x.dev.made && x.dev.page), mine.slice(0,1));

 console.log('\n❸ ★★ 名前なし（自動の名前）の端末でも、古い中身からの保存は止まる');
 /* GAS は版番号を上げずに書きます。それと同じに、クラウドの c2 だけを裏で書きかえます */
 await pg.evaluate((a)=>{ var d=JSON.parse(sessionStorage.getItem('__fakedb')||'{}'); var k=a[0]+'/c2'; if(d[k]){ d[k].status='契約書送付'; }
   sessionStorage.setItem('__fakedb', JSON.stringify(d)); try{ window.__seed(a[0],'c2',d[k]); }catch(e){} }, [CT]);
 dlg.length = 0;
 await editLocal('c2', 'contractor', '契約者2（古い画面で直した）');
 await push();
 const c2 = await ctCloud('c2');
 ok('★★ クラウドの c2 は、裏で進めた中身のまま（上書きされない）', !!c2 && c2.status==='契約書送付' && c2.contractor==='契約者2', c2 && [c2.status, c2.contractor]);
 ok('★ 「中身が新しくなっています（保存していません）」と知らせた', dlg.some(m=>/中身が新しくなっています/.test(m)), dlg);

 console.log('\n❹ 画面のエラー');
 ok('★ エラーなし', errs.length===0, errs);
 if(F) console.log('\n--- 手がかり（画面の記録）---\n' + logs.filter(l=>/契約|保存|止め|名前|古い/.test(l)).slice(-15).join('\n'));
 await b.close();
 console.log('\nPASS='+P+'  FAIL='+F);
 process.exit(F?1:0);
})();
