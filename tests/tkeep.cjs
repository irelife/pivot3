/* ★ 画面が知らない欄を、保存で消さない（2026/12/11）
 *   GAS が足した欄（tenantMail など）は、画面の中身にないことがある。
 *   保存はカードをまるごと書き直すので、そのままだと消えていた。
 *   ここで見ること
 *     ① クラウドにあって画面にない上の欄は、前の値が残る
 *     ② 画面にある欄は、画面の値が勝つ（古いクラウドの値に戻さない）
 *     ③ 版番号などの印（rev・updatedAt2・updatedBy2）は持ち越さない
 */
const {chromium}=(function(){ try{ return require('playwright'); } catch(e){ return require('playwright-core'); } })();
const DIR = require('path').resolve(process.argv[2] || require('path').join(__dirname, '..'));
let P=0,F=0; const ok=(n,c,x)=>{ if(c){P++;console.log('  ✅ '+n);} else {F++;console.log('  ❌ '+n+(x!==undefined?('  → '+JSON.stringify(x)):''));} };
(async()=>{
  const b=await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  const pg=await b.newPage();
  await pg.route('**://**', r=>{ const u=r.request().url(); if(u.startsWith('file://')) return r.continue(); return r.fulfill({status:200,contentType:'application/javascript',body:'/* stub */'}); });
  await pg.goto('file://'+DIR+'/pivot4/index.html'); await pg.waitForTimeout(1200);
  const has = await pg.evaluate(()=>typeof window.__p4KeepUnknown === 'function');
  ok('★ 保存の前に「知らない欄を残す」係がある', has);
  const r = await pg.evaluate(()=>{
    var prev = { id:'c1', property:'アルファプラスビル', room:'310', contractor:'林', tenantMail:'a@example.com', shinsa:'承認', rev:5, updatedAt2:'x', updatedBy2:'GAS' };
    var d = { id:'c1', property:'アルファプラスビル', room:'310', contractor:'林 香里', memo:'画面で直した' };
    return window.__p4KeepUnknown(d, prev);
  });
  ok('★★ 画面が知らない tenantMail が残る', r.tenantMail === 'a@example.com', r);
  ok('★★ 画面が知らない shinsa も残る', r.shinsa === '承認', r);
  ok('★ 画面で直した contractor は画面の値', r.contractor === '林 香里', r);
  ok('★ 画面で足した memo もある', r.memo === '画面で直した', r);
  ok('★ rev・updatedAt2・updatedBy2 は持ち越さない', r.rev === undefined && r.updatedAt2 === undefined && r.updatedBy2 === undefined, r);
  const r2 = await pg.evaluate(()=>window.__p4KeepUnknown({ id:'c2', a:1 }, null));
  ok('★ 前のカードがないとき（新しいカード）はそのまま', JSON.stringify(r2) === JSON.stringify({ id:'c2', a:1 }), r2);
  await b.close();
  console.log('\n合格 '+P+' / 失敗 '+F); process.exit(F?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
