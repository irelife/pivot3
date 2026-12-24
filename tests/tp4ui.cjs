/* ★★ PIVOT4 だけの見た目の検査
 *
 *   ① 契約カードの ×（削除）が、スマホの幅でも いつも見えている
 *      （css/swipe-del.css がスマホでは ×を隠すので、
 *        PIVOT4 だけ css/pivot4.css で出し直しています）
 *   ② 指で押せる大きさ（38px以上）になっている
 *   ③ PIVOT3 は、これまでどおり（スマホでは ×を隠す）
 *   ④ PIVOT4 のアイコンが、PIVOT3 と別の絵になっている
 *   ⑤ pivot4.css は PIVOT3 の index.html からは読まれていない
 *   ⑥ ★2026/12/01「鍵準備」のカードが、鍵交換の前にある（PIVOT4 だけ）
 *      押すと今日の日付がつき、もう一度押すと消える
 *   ⑦ ★2026/12/24 トップ画面のカードに「鍵準備」の札が出る（PIVOT4 だけ）
 */
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const {chromium}=(function(){ try{ return require('playwright'); }
                              catch(e){ return require('playwright-core'); } })();
const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..'));

let P=0,F=0;
const ok=(n,c,x)=>{ if(c){P++;console.log('  ✅ '+n);} else {F++;console.log('  ❌ '+n+(x!==undefined?('  → '+JSON.stringify(x)):''));} };

/* index.html から、読んでいる css の並びを取り出します */
function cssList(html){
  const out = [], re = /<link rel="stylesheet" href="(?:\.\.\/)?(css\/[^"?]+\.css)[^"]*">/g;
  let g; while((g = re.exec(html))) out.push(g[1]);
  return out;
}
/* カード1枚だけの、ためし用の画面を作ります */
function testPage(list){
  return '<!doctype html><html lang="ja"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    list.map(f => '<link rel="stylesheet" href="file://' + DIR + '/' + f + '">').join('') +
    /* ふだんの画面は、見ているところ以外を隠します。
       ここはカード1枚だけの ためし用なので、出しておきます。 */
    /* ふだんの画面は、見ているところ以外を隠します。
       ここはカード1枚だけの ためし用なので、出しておきます。
       幅は、実際の並びと同じ 300px にそろえます（минmax(300px,1fr)）。 */
    '<style>#kb-view{display:block !important;}' +
    '.kb-grid{display:flex;gap:18px;align-items:flex-start;}' +
    '.kb-grid > .ct-card{width:300px;flex:0 0 300px;}</style>' +
    '</head><body><div id="kb-view"><div class="kb-grid">' +
    '<div class="ct-card status-apply" data-id="c1">' +
      '<button class="ct-card-del">×</button>' +
      '<div class="ct-head"><span class="ct-head-left">' +
        '<span class="ct-type-label ct-type-indiv">個人</span>' +
        '<span class="ct-ad-label">AD200%</span>' +
      '</span>' +
      /* ★2026/11/25 右側（日付＋プルダウン）も入れます。
           ここが無いと「枠からはみ出す」を捕まえられません。 */
      '<div class="ct-status-box">' +
        '<span class="ct-status-date"><span class="ct-status-date-arrow">📅</span>11/21' +
        '<span class="ct-status-date-edit">✎</span></span>' +
        '<select class="ct-status-select"><option>審査完了</option></select>' +
      '</div></div>' +
      '<div class="ct-main"><div class="ct-body"><div class="card-title">カンパネラ 101号</div></div></div>' +
    '</div></div></div></body></html>';
}

(async()=>{
 const p3html = fs.readFileSync(path.join(DIR,'index.html'),'utf8');
 const p4html = fs.readFileSync(path.join(DIR,'pivot4','index.html'),'utf8');

 console.log('\n❶ 読み込みの決まり');
 const p3css = cssList(p3html), p4css = cssList(p4html);
 ok('★★ pivot4.css は PIVOT4 だけが読む', p4css.includes('css/pivot4.css') && !p3css.includes('css/pivot4.css'),
    { P3:p3css.includes('css/pivot4.css'), P4:p4css.includes('css/pivot4.css') });
 ok('★★ pivot4.css は いちばん最後に読む（ほかを上書きできる）',
    p4css[p4css.length-1] === 'css/pivot4.css', p4css);

 console.log('\n❷ ★ アイコンが、PIVOT3 と別の絵になっている');
 const pick = (h, re) => { const m = h.match(re); return m ? m[1] : ''; };
 const AT = /<link rel="apple-touch-icon" href="data:image\/png;base64,([^"]+)">/;
 const FV = /<link rel="icon" href="data:image\/png;base64,([^"]+)">/;
 const a3 = pick(p3html, AT), a4 = pick(p4html, AT);
 const f3 = pick(p3html, FV), f4 = pick(p4html, FV);
 ok('★ PIVOT3 にアイコンがある', !!a3);
 ok('★ PIVOT4 にアイコンがある', !!a4);
 ok('★★ ホーム画面のアイコンが、2つで違う', !!a4 && a4 !== a3);
 ok('★★ タブのアイコンも、2つで違う',     !!f4 && f4 !== f3);

 const b=await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});

 /* ---- スマホの幅（PIVOT4）---- */
 console.log('\n❸ ★ スマホの幅で、PIVOT4 の × が出ている');
 const tmp4 = path.join(os.tmpdir(), 'pv4_' + Date.now() + '.html');
 fs.writeFileSync(tmp4, testPage(p4css), 'utf8');
 const sp=await b.newPage({viewport:{width:390,height:844}});
 await sp.goto('file://' + tmp4);
 await sp.waitForTimeout(400);
 const m4 = await sp.evaluate(()=>{
   const el = document.querySelector('.ct-card-del');
   if(!el) return null;
   const cs = getComputedStyle(el), r = el.getBoundingClientRect();
   const hl = document.querySelector('.ct-head-left');
   return { display:cs.display, opacity:cs.opacity, w:Math.round(r.width), h:Math.round(r.height),
            padL: hl ? getComputedStyle(hl).paddingLeft : '' };
 });
 ok('★ ×のボタンがある', !!m4, m4);
 ok('★★ 隠れていない（display）', !!m4 && m4.display !== 'none', m4);
 ok('★★ 透明になっていない（opacity=1）', !!m4 && m4.opacity === '1', m4);
 ok('★★ 指で押せる大きさ（38px以上）', !!m4 && m4.w >= 38 && m4.h >= 38, m4);
 /* ★2026/11/25 「44px ずらす」という数字で見ていましたが、
      数字そのものに意味はありません。見たいのは
      「×と、個人の札が、重なっていないか」です。
      実際の位置で見ます（44px だと右がはみ出していました）。 */
 const lap4 = await sp.evaluate(()=>{
   const del = document.querySelector('.ct-card-del');
   const lab = document.querySelector('.ct-type-label');
   if(!del || !lab) return null;
   const d = del.getBoundingClientRect(), l = lab.getBoundingClientRect();
   return { すきま: Math.round(l.left - d.right) };
 });
 ok('★★ ×と「個人」の札が、重なっていない', !!lap4 && lap4.すきま >= 0, lap4);

 console.log('\n❸-2 ★★ 日付とプルダウンが、カードの枠からはみ出していない');
 const over4 = await sp.evaluate(()=>{
   const card = document.querySelector('.ct-card');
   const box  = document.querySelector('.ct-status-box');
   if(!card || !box) return null;
   const cr = card.getBoundingClientRect(), br = box.getBoundingClientRect();
   const cs = getComputedStyle(card);
   return { はみ出し: Math.round(br.right - (cr.right - parseFloat(cs.paddingRight))),
            カード幅: Math.round(cr.width) };
 });
 ok('★ 右側の箱がある', !!over4, over4);
 ok('★★ カードの枠から、はみ出していない', !!over4 && over4.はみ出し <= 0, over4);

 /* ---- パソコンの幅（PIVOT4）---- */
 console.log('\n❹ パソコンの幅でも、PIVOT4 は × が出ている');
 const dp=await b.newPage({viewport:{width:1280,height:900}});
 await dp.goto('file://' + tmp4);
 await dp.waitForTimeout(400);
 const d4 = await dp.evaluate(()=>{
   const el = document.querySelector('.ct-card-del'); if(!el) return null;
   const cs = getComputedStyle(el); return { display:cs.display, opacity:cs.opacity };
 });
 ok('★ マウスを乗せなくても見える', !!d4 && d4.display !== 'none' && d4.opacity === '1', d4);

 /* ---- スマホの幅（PIVOT3）---- */
 console.log('\n❺ ★ PIVOT3 は、これまでどおり（スマホでは ×を隠す）');
 const tmp3 = path.join(os.tmpdir(), 'pv3_' + Date.now() + '.html');
 fs.writeFileSync(tmp3, testPage(p3css), 'utf8');
 const sp3=await b.newPage({viewport:{width:390,height:844}});
 await sp3.goto('file://' + tmp3);
 await sp3.waitForTimeout(400);
 const m3 = await sp3.evaluate(()=>{
   const el = document.querySelector('.ct-card-del'); if(!el) return null;
   const cs = getComputedStyle(el);
   const hl = document.querySelector('.ct-head-left');
   return { display:cs.display, padL: hl ? getComputedStyle(hl).paddingLeft : '' };
 });
 ok('★★ PIVOT3 のスマホでは、×は隠れたまま', !!m3 && m3.display === 'none', m3);
 ok('★★ PIVOT3 の「個人／AD」の位置は、変わっていない',
    !!m3 && parseFloat(m3.padL || '0') < 40, m3);

 /* ---- ★2026/12/01「鍵準備」のカード ---- */
 console.log('\n❻ ★★ 鍵準備のカード（PIVOT4 だけ）');
 async function cards(url){
   const pg = await b.newPage({viewport:{width:430,height:950}});
   pg.on('dialog', d=>d.dismiss());
   await pg.goto(url);
   await pg.waitForTimeout(2200);
   const r = await pg.evaluate(()=>{
     const ov = document.getElementById('pivot-login'); if(ov) ov.remove();
     window.autoSave = function(){};          /* 保存はここでは見ません */
     const kb = document.getElementById('kb-view'); if(kb) kb.style.display = 'block';
     let err = null;
     try{ openSheet(); }catch(e){ err = String(e); }
     const keys = () => [...document.querySelectorAll('#sheet-item-summary .dd-item')]
                          .map(x => x.getAttribute('data-key'));
     const out = { err:err, prefix:(typeof insPrefix==='function'?insPrefix():''), keys:keys() };
     /* ★ 画面に出ているものだけで見ます（中の変数はのぞきません） */
     const card = () => [...document.querySelectorAll('#sheet-item-summary .dd-item')]
                          .find(x => x.getAttribute('data-key') === 'keyPrep') || null;
     if(out.keys.indexOf('keyPrep') >= 0){
       try{ setItemGot('keyPrep', true); }catch(e){ out.err = String(e); }
       let el = card();
       out.text    = el ? el.textContent.replace(/\s+/g,' ').trim() : '';
       out.onDate  = el ? (el.querySelector('.dd-date-edit') || {}).value : null;
       out.onGot   = !!(el && el.className.indexOf('in-zone') >= 0);
       try{ setItemGot('keyPrep', false); }catch(e){ out.err = String(e); }
       el = card();
       out.offText = el ? el.textContent.replace(/\s+/g,' ').trim() : '';
       out.offDate = el ? (el.querySelector('.dd-date-edit') || {}).value : null;
       out.offGot  = !!(el && el.className.indexOf('in-zone') >= 0);
     }
     return out;
   });
   await pg.close();
   return r;
 }
 const c4 = await cards('file://' + DIR + '/pivot4/index.html');
 const c3 = await cards('file://' + DIR + '/index.html');
 const t = new Date();
 const todayStr = t.getFullYear() + '-' + String(t.getMonth()+1).padStart(2,'0') + '-' + String(t.getDate()).padStart(2,'0');
 const md = todayStr.slice(5).replace('-','/');

 ok('★ 編集シートが開く（PIVOT4）', !c4.err, c4.err);
 ok('★★ PIVOT4 に「鍵準備」のカードがある', c4.keys.indexOf('keyPrep') >= 0, c4.keys);
 ok('★★ 鍵準備は、鍵交換の「前」にある',
    c4.keys.indexOf('keyPrep') >= 0 &&
    c4.keys.indexOf('keyPrep') < c4.keys.indexOf('keyExchange'),
    { keyPrep:c4.keys.indexOf('keyPrep'), keyExchange:c4.keys.indexOf('keyExchange') });
 // 12/9 サイ決定：PIVOT4 から「鍵渡しメール」「電子署名」を外した（p3Only）。鍵準備は請求書の次・鍵交換の直前に並ぶ
ok('★★ PIVOT4 に鍵渡しメール・電子署名が出ない', c4.keys.indexOf('keyMail') < 0 && c4.keys.indexOf('esignDate') < 0, c4.keys);
ok('★★ 鍵準備は鍵交換の直前にある（鍵のことが並ぶ）',
    c4.keys.indexOf('keyPrep') >= 0 && c4.keys.indexOf('keyPrep') + 1 === c4.keys.indexOf('keyExchange'), c4.keys);
 ok('★★ 押すと取得ずみになる', c4.onGot === true, c4.onGot);
 ok('★★ 押すと、今日の日付が自動でつく', c4.onDate === todayStr, { got:c4.onDate, today:todayStr });
 ok('★★ カードに日付と OK が出る',
    !!c4.text && c4.text.indexOf(md) >= 0 && c4.text.indexOf('OK') >= 0, c4.text);
 ok('★★ もう一度押すと、取得が解ける', c4.offGot === false, c4.offGot);
 ok('★★ もう一度押すと、日付も消える',
    !c4.offDate && (c4.offText || '').indexOf(md) < 0, { d:c4.offDate, t:c4.offText });
 ok('★★ 鍵交換のカードは、これまでどおり残っている', c4.keys.indexOf('keyExchange') >= 0, c4.keys);
 ok('★★ PIVOT3 には出さない（これまでどおり）', c3.keys.indexOf('keyPrep') < 0, c3.keys);
 ok('★ PIVOT3 の鍵交換は、そのまま', c3.keys.indexOf('keyExchange') >= 0, c3.keys);

 /* ---- ★2026/12/24 トップ画面の「鍵準備」の札 ---- */
 console.log('\n❼ ★★ トップ画面のカードに鍵準備の札（PIVOT4 だけ）');
 /* 岡山からの依頼：「鍵準備したものが、このトップ画面で確認できるように。
    鍵の準備は怖いので、かなりチェックしている」
    カードを開かずに分かることが大事なので、カードの作りを直に見ます。 */
 const CARD = { id:'kp-test', property:'テスト物件', room:'106', contractor:'テスト 太郎',
                type:'個人', contractDate:'2027-02-01', applyDate:'2026-11-19',
                keyPrep:'済', itemDates:{ keyPrep:'2026-12-01' },
                updatedAt:'2026-12-01T00:00:00Z' };
 async function cardOf(url){
   const pg = await b.newPage({viewport:{width:430,height:950}});
   pg.on('dialog', d=>d.dismiss());
   await pg.goto(url);
   await pg.waitForTimeout(2200);
   const r = await pg.evaluate((c)=>{
     const ov = document.getElementById('pivot-login'); if(ov) ov.remove();
     let html = '', err = null;
     try{ html = KB.renderCard(c); }catch(e){ err = String(e); }
     const d = document.createElement('div'); d.innerHTML = html;
     const kp = d.querySelector('.ct-keyprep');
     let noneHtml = '';
     try{ noneHtml = KB.renderCard(Object.assign({}, c, { keyPrep:'', itemDates:{} })); }catch(e){}
     return {
       err: err,
       badge: !!kp,
       text: kp ? kp.textContent.replace(/\s+/g,'') : '',
       hasIcon: !!(kp && kp.querySelector('img')),
       inMain: !!(kp && kp.closest('.ct-main')),
       inHead: !!(kp && kp.closest('.ct-head-left')),
       okText: !!(kp && kp.querySelector('.kp-ok')),
       noneWhenUnset: noneHtml.indexOf('ct-keyprep') < 0,
       cardClass: (d.firstElementChild ? d.firstElementChild.className : ''),
       noBandWhenUnset: noneHtml.indexOf('ct-kp-on') < 0
     };
   }, CARD);
   await pg.close();
   return r;
 }
 const k4 = await cardOf('file://' + DIR + '/pivot4/index.html');
 const k3 = await cardOf('file://' + DIR + '/index.html');

 ok('★ カードが作れる（PIVOT4）', !k4.err, k4.err);
 ok('★★ PIVOT4 のカードに「鍵準備」の札が出る', k4.badge === true, k4);
 ok('★★ 札に日付が出る（12/01）', k4.text.indexOf('12/01') >= 0, k4.text);
 ok('★★ 札に「鍵準備」と書いてある', k4.text.indexOf('鍵準備') >= 0, k4.text);
 ok('★ 鍵の絵も付いている', k4.hasIcon === true, k4);
 /* ★2026/12/24 その2「ちっちゃくて見えない」と言われたので、
      上の段から、カードの右の空いているところへ移して大きくしました。 */
 ok('★★ 札は、カードの右（本文の横）にある', k4.inMain === true, k4);
 ok('★★ 上の段（個人／AD のとなり）には、もう置かない', k4.inHead === false, k4);
 ok('★★ 「OK」と大きく出る', k4.okText === true && k4.text.indexOf('OK') >= 0, k4.text);
 ok('★★ 鍵準備がまだのカードには、札を出さない', k4.noneWhenUnset === true, k4);

 /* ★2026/12/24 その3：鍵準備ずみのカードは、右のふちを水色にします（案3）。
      いまの状態の色（赤＝不備あり など）は消しません。
      消すと、不備ありの赤が見えなくなり、見落とすからです。      */
 ok('★★ 鍵準備ずみのカードに、水色のふちの印（ct-kp-on）が付く',
    k4.cardClass.indexOf('ct-kp-on') >= 0, k4.cardClass);
 ok('★★ まだのカードには、ふちの印を付けない', k4.noBandWhenUnset === true, k4);
 ok('★★ いまの状態の色は、消していない（不備ありなら赤のまま）',
    k4.cardClass.indexOf('status-') >= 0, k4.cardClass);
 ok('★★ PIVOT3 のカードには、ふちの印を付けない',
    (k3.cardClass || '').indexOf('ct-kp-on') < 0, k3.cardClass);
 ok('★★ PIVOT3 のカードには出さない（これまでどおり）', k3.badge === false, k3);

 /* 札の見た目は PIVOT4 だけの css/pivot4.css に置きます */
 const kpCss = fs.readFileSync(path.join(DIR,'css','pivot4.css'),'utf8');
 ok('★★ 札の見た目は pivot4.css にある', /\.ct-keyprep/.test(kpCss));
 ok('★★ ふちの水色も pivot4.css にある', /\.ct-kp-on::after/.test(kpCss));
 ok('★ PIVOT3 の index.html は pivot4.css を読んでいない', !/pivot4\.css/.test(p3html));

 await b.close();
 try{ fs.unlinkSync(tmp4); fs.unlinkSync(tmp3); }catch(e){}
 console.log('\nPASS='+P+'  FAIL='+F);
 process.exit(F?1:0);
})();
