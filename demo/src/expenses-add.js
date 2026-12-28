/* ---- only in the trial ---- */
function addPot(x){if(S.plan)MON.keepPlan(S);else S.plan={start:mkey(),base:0,thr:0,pct:0};S.pots=S.pots||[];if(!S.pots.length)x.share=100;S.pots.push(x)}
/* the part of a deleted pot goes to the first one that is left, so the parts are still 100% */
function dropPot(x){MON.keepPlan(S);S.pots=S.pots.filter(z=>z!==x);if(S.pots.length&&x.share)S.pots[0].share=r2((+S.pots[0].share||0)+x.share);save();render()}
/* nothing was written yet: sentences to tap, which are said to Orion in the chat */
function hello(){if(Object.values(S.months).some(m=>m.log.length||(m.in||[]).length||m.salary>0))return '';
 return `<section class="card" id="hello"><h2>מתחילים מכאן</h2><div class="mu" style="margin:2px 0 10px;font-size:14px">לוחצים על משפט, ו-Orion רושם:</div><div style="display:flex;flex-wrap:wrap;gap:8px">${['קפה 14 שקלים','דלק 200 שקל','קיבלתי 100 שקל מתנה'].map(t=>`<button class="add" style="padding:0 14px" data-say="${t}">${t}</button>`).join('')}</div><div class="mu" style="margin-top:10px">או בלי צ׳אט: בכפתור "הוסף" ליד כל קטגוריה.</div></section>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-say]');if(b&&window.parent.DEMO)window.parent.DEMO.say(b.dataset.say)});
