/* ================= only in the trial: the opening, the consent, the example, the chat with the trial's own server, export and delete ================= */
window.DEMO=(function(){
var SERVER='%SERVER%',R=DS_REAL,EX=DS_EXAMPLE,CONSENT=1;
var OFF="הצ'אט לא זמין כרגע",ONLY=' כל השאר ממשיך לעבוד.';
function g(k){try{return R.getItem(k)||''}catch(e){return ''}}
function put(k,v){try{if(v==='')R.removeItem(k);else R.setItem(k,v);return true}catch(e){return false}}
function js(k,d){try{var v=JSON.parse(g(k));return v==null?d:v}catch(e){return d}}
function plain(t,kind){var e=new Error(t);e.plain=true;e.kind=kind;return e}
function agreed(){return js('consent',{}).v===CONSENT}
function hasData(){return ['db:events','db:tasks'].some(function(k){return (g(k)||'[]')!=='[]'})||/"log":\[\{|"in":\[\{/.test(g('db:app_state'))}

/* ---------- the trial's server: only the chat, the code and the count of days ---------- */
async function call(body,ms){
  if(!SERVER)throw plain(OFF+'.'+ONLY,'off');
  var c=new AbortController(),t=setTimeout(function(){c.abort()},ms||60000),j=null;
  try{var r=await fetch(SERVER,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({code:g('code'),key:g('key')},body)),signal:c.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});j=await r.json()}catch(e){j=null}
  clearTimeout(t);
  if(j&&j.ok===true)return j;
  var k=j&&typeof j.error==='string'?j.error:'off';
  if(k==='limit')throw plain('נגמרו ההודעות להיום. כל השאר ממשיך לעבוד.',k);
  if(k==='stopped'){put('code_state','stopped');throw plain('קוד ההזמנה הזה כבר לא פעיל.'+ONLY,k)}
  if(k==='code'){put('code_state','bad');put('key','');throw plain('קוד ההזמנה לא מתאים. אפשר לתקן אותו בפרופיל, במסך "צ\'אט וקוד הזמנה".',k)}
  if(k==='locked')throw plain('היו יותר מדי ניסיונות עם קודים שגויים. אפשר לנסות שוב בעוד שעה.'+(g('welcomed')?ONLY:''),k);
  if(k==='pictures')throw plain('נגמרו התמונות להיום. אפשר לכתוב את הפרטים במקום.',k);
  if(k==='size')throw plain('ההודעה או התמונה גדולות מדי.',k);
  if(k==='turn')throw plain('השיחה נקטעה באמצע. כדאי לבדוק מה נרשם, ולשלוח שוב.',k);
  throw plain(OFF+'.'+ONLY,'off')}
function tidyCode(v){return String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,24)}
function showCode(v){return (v.match(/.{1,4}/g)||[]).join('-')}
/* the code gets a key for this phone, once. After that only the key and the code together are accepted */
async function join(code){var j=await call({a:'join',code:code,key:''},20000);if(!/^[0-9a-f]{64}$/.test(j.key||''))throw plain(OFF+'.'+ONLY,'off');put('code',code);put('key',j.key);put('code_state','')}
async function ready(){var st=g('code_state');
  if(!g('code')||st==='bad')throw plain('צריך קוד הזמנה כדי לדבר עם Orion. ממלאים אותו בפרופיל, במסך "צ\'אט וקוד הזמנה".','code');
  if(!g('key'))await join(g('code'))}

/* a day of use: only the date. What was not sent waits here */
var sending=false;
function day(){if(EX||!agreed()||document.hidden||!DATA_STATE.ok)return;var d=ilDay(Date.now()),l=js('days',[]);
  if(g('day_sent')!==d&&l.indexOf(d)<0){l.push(d);put('days',JSON.stringify(l.slice(-40)))}days()}
async function days(){var l=js('days',[]);if(sending||!l.length||!g('code')||g('code_state')||!SERVER)return;sending=true;
  try{await ready();await call({a:'day',days:l},20000);put('days',JSON.stringify(js('days',[]).filter(function(d){return l.indexOf(d)<0})));put('day_sent',l.sort().pop())}catch(e){}sending=false}

/* ---------- the chat ---------- */
/* deleting is only by a tap on this button */
function yes(q,label){return new Promise(function(ok){var d=dlg('okDlg'),row=mk('div','row'),a=mk('button','','לא'),b=mk('button','danger',label),done=false;
  function end(v){if(done)return;done=true;ok(v);if(d.open)d.close()}
  a.type=b.type='button';a.onclick=function(){end(false)};b.onclick=function(){end(true)};d.onclose=function(){end(false)};
  d.appendChild(mk('h2','','רגע לפני'));d.appendChild(mk('p','',q)).dir='auto';row.appendChild(a);row.appendChild(b);d.appendChild(row);d.showModal();a.focus()})}
async function chat(body,onStep){
  await ready();var E=await ENGINE;await E.currency();
  try{return{reply:await E.chat({messages:body.messages,tz:body.tz,profile:{name:P.name,tone:P.tone,length:P.len,custom:P.custom},emit:onStep,confirm:yes,
    send:async function(b){var j=await call(Object.assign({a:'chat'},b));if(typeof j.left==='number')put('left',JSON.stringify({d:ilDay(Date.now()),n:j.left}));day();return j}})}}
  catch(e){if(!e.plain)console.error('chat',e);throw e.plain?e:plain(OFF+'.'+ONLY,'off')}}
function noSend(){if(conv||convBusy)endConv();toast('זו רק דוגמה, אז אי אפשר לשלוח כאן. "יציאה" למעלה מחזירה לנתונים שלך.')}
/* a sentence that was tapped on an empty screen */
function say(t){if(document.querySelector('dialog[open]'))return;show('chat');if(EX){noSend();return}sendText(t)}

/* ---------- empty screens ---------- */
function tipB(t,fn,c){var b=mk('button',c||'tipB',t);b.type='button';b.onclick=fn||function(){say(t)};return b}
var tipBox=mk('div');tipBox.id='tips';tipBox.hidden=true;$('greet').insertAdjacentElement('afterend',tipBox);
function tips(){var on=!EX&&!history.length&&!archive.length;if(tipBox.hidden===!on&&tipBox.firstChild)return;tipBox.hidden=!on;tipBox.textContent='';if(!on)return;
  var a=mk('div');['קפה 14 שקלים','אימון מחר בשש','לקנות חלב'].forEach(function(t){a.appendChild(tipB(t))});tipBox.appendChild(a);tipBox.appendChild(tipB('להראות לי דוגמה',function(){example(true)},'tipL'))}
function calHint(b){if(evs.length||EX||(g('db:events')||'[]')!=='[]')return;var c=mk('div','calH glass'),r=mk('div');c.appendChild(mk('b','','היומן עוד ריק'));c.appendChild(mk('p','','לוחצים על משפט, או על + למעלה:'));
  ['אימון מחר בשש','רופא ביום חמישי ב-10','לקנות חלב'].forEach(function(t){r.appendChild(tipB(t))});c.appendChild(r);b.appendChild(c)}

/* ---------- the example: another place on the phone. The friend's own data is never opened for writing ---------- */
function example(on){
  if(on){var p={};['theme','accent','acv','tsize','motion','sound','star','bg','week','h24','cur'].forEach(function(k){p[k]=P[k]});p.name='נועה';p.intro='off';p.digest=true;
    try{DS_SHOW.clear();DS_SHOW.setItem('prof',JSON.stringify(p))}catch(e){toast('אין מספיק מקום בטלפון בשביל הדוגמה.');return}
    if(!dsExample(true)){toast('הדפדפן הזה לא מאפשר דוגמה.');return}}
  else{dsExample(false);DS_SHOW.clear()}
  location.reload()}
var TALK=[['user','קפה 14 שקלים'],['assistant','רשמתי 14 ₪ בבילויים. נשארו לך 186 ₪ עד התקרה.'],['user','יש לי זמן להתאמן מחר?'],['assistant','מחר יש לך רק תור לשיניים ב-10:00. אפשר ב-18:00 עד 19:30. לקבוע?']];
async function seed(){var E=await ENGINE,tz='Asia/Jerusalem',t=ilDay(Date.now());
  function run(n,a){return E.runTool(n,a,tz,undefined,{any:true,delete:false}).then(function(r){if(r&&r.error)console.error('example',n,r.error);return r})}
  function at(n,h){return dAdd(t,n)+'T'+h+':00'}
  var L=[['set_wallet',{action:'set',amount:4200}],['set_wallet',{action:'set',amount:260,account:'cash'}],['set_salary',{amount:9200,received:true}],['manage_money_in',{action:'add',kind:'job',name:'שיעור פרטי',amount:350}],
    ['set_category_cap',{category:'מזון',cap:1600}],['set_category_cap',{category:'בילויים',cap:600}],['set_category_cap',{category:'תחבורה',cap:500}],
    ['add_expense',{category:'מזון',amount:412.6,note:'קנייה שבועית'}],['add_expense',{category:'מזון',amount:87,note:'ירקות'}],['add_expense',{category:'תחבורה',amount:220,note:'דלק'}],['add_expense',{category:'בילויים',amount:400,note:'הופעה'}],['add_expense',{category:'בילויים',amount:14,note:'קפה'}],['add_expense',{category:'חשבונות',amount:310,note:'חשמל'}],
    ['manage_recurring',{action:'create',name:'שכירות',amount:3100,day:28,category:'חשבונות',icon:'🏠'}],['manage_recurring',{action:'create',name:'מוזיקה',amount:20,day:15,category:'בילויים',icon:'🎵'}],
    ['create_calendar_event',{title:'תור לשיניים',start_at:at(1,'10:00'),end_at:at(1,'10:45'),icon:'🦷',color:'blue',location:'מרפאה'}],['create_calendar_event',{title:'ארוחת ערב עם דנה',start_at:at(0,'20:00'),end_at:at(0,'22:00'),icon:'🍝',color:'pink'}],
    ['create_calendar_event',{title:'אימון',start_at:at(2,'18:00'),end_at:at(2,'19:00'),icon:'🏋️',color:'green',recurrence:{every:1,unit:'week'}}],['create_calendar_event',{title:'פגישת צוות',start_at:at(3,'09:30'),end_at:at(3,'10:30'),icon:'💼',color:'orange'}],
    ['add_task',{title:'לקנות חלב',due:t,icon:'🥛'}],['add_task',{title:'לשלם ארנונה',due:dAdd(t,3),icon:'🧾',repeat:'month'}],['add_task',{title:'להחזיר ספר לספרייה',icon:'📚'}],['save_memory',{text:'ישנה בערך ב-23:30'}]];
  for(var i=0;i<L.length;i++)await run(L[i][0],L[i][1]);
  var r=await E.api({action:'state_get'}),S=r.state;S.plan={start:S.cur,base:600,thr:0,pct:0};S.pots=[{id:'x1',name:'חופשה ביוון',icon:'🏝️',share:70,saved:2450,goal:6000,due:''},{id:'x2',name:'לכל מקרה',icon:'🛟',share:30,saved:1200,goal:0,due:''}];
  await E.api({action:'state_set',state:S,version:r.version});
  var now=Date.now();TALK.forEach(function(m,i){archive.push({t:new Date(now-(TALK.length-i)*60000).toISOString(),role:m[0],text:m[1]})});saveArch();await syncHist();
  DS.setItem('ver','1');DS.setItem('seeded','1')}
async function startExample(){document.body.classList.add('ex');var b=mk('div'),i=mk('div'),x=mk('button','','יציאה');b.id='exB';b.setAttribute('role','status');i.appendChild(mk('span','','דוגמה: הכול כאן מומצא'));x.type='button';x.onclick=function(){example(false)};i.appendChild(x);b.appendChild(i);document.body.appendChild(b);
  if(!DS.getItem('seeded'))try{await seed()}catch(e){console.error('example',e);toast('הדוגמה לא נטענה עד הסוף.')}
  history=archive.slice(-4).map(function(m,i){return{role:m.role,text:m.text,steps:i===1?[{id:1,text:'רושם את הקפה',ok:true,result:'בילויים: 414 מתוך 600 ₪'}]:i===3?[{id:1,text:'מחפש זמן פנוי ביומן',ok:true,result:'יום אחד עם זמן פנוי'}]:undefined,secs:2}});render();
  dirty={cal:true,exp:true};tk=null;ensureLoaded(ORDER[curView()]);homeSum.refresh();recRun()}

/* ---------- export, import, delete ---------- */
async function doExport(){try{var E=await ENGINE,txt=JSON.stringify(E.exportData(DS),null,1),name='orion-nisayon-'+ymd(new Date())+'.json',f=null;
  function kept(){put('exp_at',String(Date.now()))}
  try{f=new File([txt],name,{type:'application/json'})}catch(e){}
  if(f&&navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f]});kept();toast('העותק מוכן');return}catch(e){if(e&&e.name==='AbortError')return}}
  var u=URL.createObjectURL(new Blob([txt],{type:'application/json'})),a=mk('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){a.remove();URL.revokeObjectURL(u)},4000);kept();toast('הקובץ ירד ל"קבצים"')
  }catch(e){toast('הייצוא לא הצליח: '+e.message)}}
$('impFile').onchange=async function(){var f=this.files&&this.files[0];if(!f)return;
  try{if(f.size>8e6)throw new Error('הקובץ גדול מדי');var E=await ENGINE,o=E.readFile(await f.text()),i=o.info;
    ask('לייבא את הקובץ?','בקובץ'+(isNaN(Date.parse(i.at))?'':' מ-'+new Date(i.at).toLocaleDateString('he-IL',{day:'numeric',month:'long'}))+': '+i.events+' אירועים, '+i.tasks+' משימות ו-'+i.money+' רישומי כסף. הוא יחליף את כל מה שיש עכשיו בגרסת הניסיון.','להחליף',async function(){await flushExp();E.putFile(R,o.data);location.reload()})}
  catch(e){toast(e.message)}};
function wipe(){ask('למחוק הכול?','כל מה שנרשם בגרסת הניסיון יימחק מהטלפון הזה: יומן, משימות, הוצאות, שיחות והגדרות. אי אפשר לשחזר, חוץ מקובץ שיוצא קודם.','להמשיך',function(){setTimeout(function(){
  ask('בטוח? זה האישור האחרון','אחרי המחיקה Orion ניסיון נפתח מההתחלה. קוד ההזמנה עדיין יעבוד.','למחוק הכול',function(){clearTimeout(pushT);pushRaw=null;R.clear();DS_SHOW.clear();location.replace(location.pathname)})
  .parentNode.lastChild.className='danger'},60)})}
/* once a week, only when there is something to lose, and one tap closes it for a week */
function weekly(){if(EX||!DATA_STATE.ok||!g('welcomed')||document.hidden||!hasData())return;var last=Math.max(+g('exp_at')||0,+g('exp_ask')||0);
  if(!last){put('exp_ask',String(Date.now()));return}if(Date.now()-last<7*864e5)return;
  if(window.INTRO_ON||document.documentElement.classList.contains('pre')||$('lock').classList.contains('on')||conv||document.querySelector('dialog[open]')){setTimeout(weekly,4000);return}
  put('exp_ask',String(Date.now()));ask('לשמור עותק של הנתונים?','הנתונים נמצאים רק בטלפון הזה. עותק ב"קבצים" שומר עליהם אם משהו קורה. זה לוקח כמה שניות.','לשמור עותק',doExport).textContent='לא עכשיו'}
function feedback(){var t='מה דעתי על Orion ניסיון:\n\nמה עבד טוב: \nמה חסר או לא עבד: \nהייתי ממשיך להשתמש? ';window.open('https://wa.me/?text='+encodeURIComponent(t),'_blank','noopener')}

/* ---------- the screens in the settings ---------- */
function dataPage(c,lock){
  hint(c,'הכול נשמר רק בטלפון הזה. אם מוחקים את האייקון או את נתוני Safari, זה נמחק.');
  if(!EX){btn(c,'⬇️ ייצוא לקובץ',doExport);btn(c,'⬆️ ייבוא מקובץ',function(){$('impFile').value='';$('impFile').click()})}
  btn(c,'🧠 מה הבוט זוכר עליי',openMem);
  if(EX)return;
  lock(c);
  btn(c,'📄 על מה הסכמתי',function(){var d=dlg('conDlg'),row=mk('div','row'),x=mk('button','primary','סגור');d.appendChild(mk('h2','','פרטיות'));TEXT.forEach(function(t){d.appendChild(mk('p','',t)).style.lineHeight='1.5'});x.type='button';x.onclick=function(){d.close()};row.appendChild(x);d.appendChild(row);d.showModal()});
  var hb=btn(c,'🗑 מחק היסטוריית שיחות',function(){},'danger');arm(hb,'לחץ שוב למחיקה סופית',async function(){history=[];await wipeHist();render();toast('ההיסטוריה נמחקה')});
  btn(c,'🗑 מחיקת הכול',wipe,'danger')}
function codePage(c){if(EX)return;
  var l=js('left',null),st=g('code_state');lab(c,'קוד ההזמנה');
  if(g('key')&&!st){hint(c,'הקוד פעיל. אפשר לשלוח עד 30 הודעות ביום.'+(l&&l.d===ilDay(Date.now())?' נשארו להיום: '+l.n+'.':''));return}
  hint(c,st==='stopped'?'הקוד הזה כבר לא פעיל, ולכן הצ\'אט סגור. כל השאר ממשיך לעבוד.':'בלי קוד הצ\'אט סגור. כל השאר עובד.');
  var i=codeIn(st?'':g('code')),e=mk('div','ph');e.setAttribute('role','alert');c.appendChild(i);c.appendChild(e);
  btn(c,'בדיקת הקוד',async function(b){var v=tidyCode(i.value);if(v.length<12){e.textContent='בקוד יש 12 אותיות ומספרים.';return}b.disabled=true;e.textContent='בודק…';try{await join(v);build();toast('הקוד עובד');day()}catch(x){e.textContent=x.message}b.disabled=false},'main')}
function codeIn(v){var i=mk('input','wK ltr');i.type='text';i.autocomplete='off';i.autocapitalize='characters';i.spellcheck=false;i.maxLength=20;i.placeholder='XXXX-XXXX-XXXX';i.value=showCode(v||'');i.setAttribute('aria-label','קוד הזמנה');return i}

/* ---------- the opening ---------- */
var TEXT=['זו גרסת ניסיון, לבני 18 ומעלה.','הנתונים נשמרים רק בטלפון הזה, ויכולים להימחק.','מה שכותבים בצ\'אט, תמונות ונתונים שנחוצים לתשובה נשלחים ל-AI של Google. Google לא משתמשת בהם לשיפור המוצרים שלה, אבל שומרת אותם לזמן מוגבל מטעמי בטיחות וחוק.','כשמדברים בקול, ייתכן ש-Apple תעבד את ההקלטה כדי להפוך אותה לטקסט.','נספרים הימים שבהם האפליקציה נפתחה וכמה הודעות נשלחו, בלי התוכן.','לא לכתוב סיסמאות, פרטי אשראי או דברים רגישים.'];
var SHARE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.500 12 3l4 3.500M7 10H5.500A1.500 1.500 0 0 0 4 11.500v8A1.500 1.500 0 0 0 5.500 21h13a1.500 1.500 0 0 0 1.500-1.500v-8a1.500 1.500 0 0 0-1.500-1.500H17"/></svg>',ADD='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.500v7M8.500 12h7"/></svg>';
var W=$('wel');
function page(title,small){vidStop();W.textContent='';W.scrollTop=0;var b=mk('div','wB'),t=mk('div','wT'),i=mk('img'),n=mk('b','','Orion ניסיון');i.src='../icon-venus-white.png';i.alt='';if(small)n.appendChild(mk('small','',small));t.appendChild(i);t.appendChild(n);b.appendChild(t);
  var h=mk('h2','',title);h.tabIndex=-1;b.appendChild(h);W.appendChild(b);W.hidden=false;setTimeout(function(){pgFocus(h)},30);return b}
function main(b,t,fn,c){var x=mk('button',c||'wP',t);x.type='button';x.onclick=function(){fn(x)};b.appendChild(x);return x}
function foot(b){var f=mk('div','wG');b.appendChild(f);return f}
function err(b){var e=mk('div','wE');e.setAttribute('role','alert');b.appendChild(e);return e}
function sInstall(){var b=page('קודם מוסיפים למסך הבית'),c=mk('div','wC'),l=mk('ol');b.appendChild(mk('p','','כך הנתונים נשמרים טוב יותר, ו-Orion נפתח כמו אפליקציה.'));
  (IOS?['לוחצים על '+SHARE+' שיתוף. אם לא רואים אותו, קודם על שלוש הנקודות.','גוללים ובוחרים "הוספה למסך הבית" '+ADD,'לוחצים "הוספה", ופותחים מהאייקון החדש.']:['פותחים את התפריט של הדפדפן.','בוחרים "הוספה למסך הבית" או "התקנה".','פותחים מהאייקון החדש.']).forEach(function(t){l.appendChild(mk('li')).innerHTML='<span>'+t+'</span>'});
  c.appendChild(l);b.appendChild(c);b.appendChild(mk('p','','את הקוד והפרטים ממלאים רק אחרי שפותחים מהאייקון.'));
  var f=foot(b);main(f,'▶ לראות את הסרטון',function(){sVideo(sInstall)});main(f,'להמשיך בכל זאת',function(){try{sessionStorage.setItem('orion-demo:stay','1')}catch(e){}next()},'wS');
  f.appendChild(mk('p','wW','בלי האייקון הנתונים עלולים להימחק, והם לא יעברו אליו אחר כך.'))}
function sVideo(back){var b=page('הכירו את Orion');b.classList.add('wV');meet(b);main(foot(b),'חזרה',function(){vidStop();back()})}
function sCode(){var b=page('מה קוד ההזמנה שלך?','הוזמנת לנסות');b.appendChild(mk('p','','הקוד הגיע אליך בהודעה. הוא אישי, אז לא מעבירים אותו הלאה.'));
  var i=codeIn(g('code')),e;b.appendChild(i);e=err(b);var f=foot(b),go=main(f,'המשך',async function(){var v=tidyCode(i.value);if(v.length<12){e.textContent='בקוד יש 12 אותיות ומספרים.';return}
    go.disabled=true;e.textContent='';go.textContent='בודק…';
    try{await join(v);next()}catch(x){e.textContent=x.message;if(x.kind==='off'){e.textContent='לא הצלחתי לבדוק את הקוד עכשיו.';if(!later.parentNode)f.insertBefore(later,vid)}}
    go.disabled=false;go.textContent='המשך'}),later=mk('button','wS',"להמשיך בלי הצ'אט, ולבדוק את הקוד אחר כך"),vid=main(f,'▶ לראות את הסרטון',function(){sVideo(sCode)},'wS');
  later.type='button';later.onclick=function(){put('code',tidyCode(i.value));put('code_state','');next()};i.onkeydown=function(v){if(v.key==='Enter'){v.preventDefault();go.click()}}}
function sConsent(){var b=page('לפני שמתחילים');var c=mk('div','wC');TEXT.forEach(function(t){c.appendChild(mk('p','',t))});c.lastChild.style.marginBottom='0';b.appendChild(c);
  main(foot(b),'אני בן או בת 18 ומעלה, ומסכים/ה',function(){if(!put('consent',JSON.stringify({v:CONSENT,at:new Date().toISOString()}))){toast('אין מקום פנוי בטלפון.');return}day();next()})}
function step(n){return 'שלב '+n+' מתוך 3, אפשר לדלג'}
function sName(){var b=page('איך לקרוא לך?',step(1)),i=mk('input');i.type='text';i.maxLength=30;i.dir='auto';i.autocomplete='given-name';i.value=P.name;i.setAttribute('aria-label','השם שלך');b.appendChild(i);var f=foot(b);function go(){P.name=i.value.trim();saveP();applyName();sWorld()}
  main(f,'המשך',go);main(f,'דילוג',sWorld,'wS');i.onkeydown=function(v){if(v.key==='Enter'){v.preventDefault();go()}}}
function sWorld(){var b=page('באיזה עולם נוח לך?',step(2));b.appendChild(mk('p','','אפשר להחליף בכל רגע בפרופיל.'));worlds(b);main(foot(b),'המשך',sMoney)}
function sMoney(){var b=page('כמה כסף נכנס לך החודש?',step(3)),k='salary',r=mk('div','wR'),e;b.appendChild(mk('p','','ככה Orion יודע כמה נשאר לך. אפשר גם להוסיף אחר כך.'));b.appendChild(mk('label','','סכום בשקלים'));var i=mk('input','ltr');i.type='text';i.inputMode='decimal';i.placeholder='0';i.setAttribute('aria-label','סכום בשקלים');b.appendChild(i);
  [['salary','משכורת'],['pocket','דמי כיס'],['other','אחר']].forEach(function(o){var x=mk('button',o[0]===k?'on':'',o[1]);x.type='button';x.setAttribute('aria-pressed',o[0]===k);x.onclick=function(){k=o[0];[].forEach.call(r.children,function(y){y.className=y===x?'on':'';y.setAttribute('aria-pressed',y===x)})};r.appendChild(x)});b.appendChild(r);
  e=err(b);var f=foot(b);main(f,'סיום',async function(x){var t=i.value.replace(/[,\s₪]/g,''),v=t?Number(t):0;if(!(v>=0&&v<1e7)){e.textContent='צריך לכתוב מספר, למשל 5000.';return}
    if(!v){finish();return}x.disabled=true;var E=await ENGINE.catch(function(){}),q=E?await E.runTool(k==='salary'?'set_salary':'manage_money_in',k==='salary'?{amount:v,received:true}:{action:'add',kind:k,amount:v},'Asia/Jerusalem'):{error:'הטעינה לא הצליחה'};x.disabled=false;
    if(q.error){e.textContent='לא נשמר: '+q.error;return}finish()});
  main(f,'דילוג',finish,'wS')}
function finish(){put('welcomed',new Date().toISOString());window.WELCOME=false;W.hidden=true;W.textContent='';try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){})}catch(e){}
  dirty={cal:true,exp:true};applyTheme();if(window.sceneSet)sceneSet();if(window.startIntro)startIntro();homeSum.refresh();tips();day()}
function next(){var stay='';try{stay=sessionStorage.getItem('orion-demo:stay')}catch(e){}
  if(!ntApp()&&!stay&&!g('code'))sInstall();else if(!g('code')||g('code_state')==='bad'&&!g('welcomed'))sCode();else if(!agreed())sConsent();else if(!g('welcomed'))sName();else finish()}

/* the data could not be brought to this version, or it is newer than this page: nothing is written, and nothing is lost */
function stopped(){window.WELCOME=true;var nw=DATA_STATE.newer,b=page(nw?'יש גרסה חדשה':'העדכון לא הסתיים');b.appendChild(mk('p','',nw?'סוגרים את Orion ופותחים אותו שוב, כדי לקבל את הגרסה החדשה. הנתונים שלך שמורים.':'הנתונים שלך לא נמחקו ולא השתנו. אפשר לנסות שוב, או לשמור עותק שלהם בינתיים.'));
  var f=foot(b);main(f,'לנסות שוב',function(){location.reload()});main(f,'לשמור עותק',doExport,'wS')}

document.addEventListener('visibilitychange',function(){if(!document.hidden){day();setTimeout(weekly,2500)}});
window.addEventListener('online',days);
if(!DATA_STATE.ok)stopped();
else if(EX)startExample();
else{if(!g('welcomed')||!agreed()){window.WELCOME=true;next()}else day();setTimeout(weekly,6000)}
setTimeout(tips,0);
return{chat:chat,noSend:noSend,say:say,tips:tips,calHint:calHint,example:example,feedback:feedback,dataPage:dataPage,codePage:codePage,isCode:function(v){v=tidyCode(v);return !!v&&v===g('code')}}})();
