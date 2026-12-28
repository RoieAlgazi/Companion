// The two pages of the trial, made from the app's own pages. Nothing is copied by hand: every line here says what is different.
export function pages({ read, once, root, here, moneyUrl, engineUrl, server }) {
	const between = (s, a, b) => { // the text from a up to b. Both must be there once
		const i = s.indexOf(a); if (i < 0 || s.indexOf(a, i + 1) >= 0) throw new Error("build: not found once: " + a);
		const j = s.indexOf(b, i); if (j < 0) throw new Error("build: no end for " + a + " : " + b);
		return s.slice(i, j);
	};
	const patch = (name) => {
		let s = read(root + "/" + name);
		const p = {
			r: (a, b) => { s = once(s, a, b, name); return p; },
			all: (a, b, n) => { const k = s.split(a).length - 1; if (k !== n) throw new Error(`build: ${name}: expected ${n}, found ${k}: ${a}`); s = s.split(a).join(b); return p; },
			cut: (a, b, to = "") => { s = once(s, between(s, a, b), to, name); return p; },
			get: (a, b) => between(s, a, b), text: () => s,
		};
		return p;
	};
	const storage = read(here + "/engine/storage.js"), code = (f) => read(here + "/" + f);
	const migrate = "(function(){\n" + read(here + "/engine/migrate.js").replaceAll("export ", "") + "\nwindow.dsMigrate=migrate})();";
	const inline = (s) => { if (/<\/script/i.test(s)) throw new Error("build: script end inside a script"); return s; };

	const start = (engine) => "<script>\n" + inline([storage, engine ? migrate : "", engine ? `(function(){
/* the data on the phone is brought to this version before anything reads it. If that fails, or the page is older than the data, nothing is written */
var m;try{m=DS_EXAMPLE?{ok:true}:dsMigrate(DS_REAL)}catch(e){m={failed:true,why:String(e&&e.message||e)}}
window.DATA_STATE=m;
if(!m.ok){var R=DS_REAL,o={};window.DS=window.DS_REAL={prefix:'orion-demo-off:',getItem:function(k){if(k in o)return o[k];try{return R.getItem(k)}catch(e){return null}},setItem:function(k,v){o[k]=String(v)},removeItem:function(k){o[k]=null},keys:function(){try{return R.keys()}catch(e){return[]}},clear:function(){}}}
else if(!DS_EXAMPLE)DS_SHOW.clear();
window.ENGINE=import('${engineUrl}');window.ENGINE.catch(function(){});
})();` : ""].join("\n")) + "\n</script>\n";

	// ---------------------------------------------------------------- the app
	const c = patch("companion.html"), ask = c.get("function ask(title", "\nasync function bkOpen");
	// name, icon, storage
	c.r("<title>Orion</title>", '<title>Orion ניסיון</title>\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">')
		.r('apple-mobile-web-app-title" content="Orion"', 'apple-mobile-web-app-title" content="Orion ניסיון"')
		.all('href="icon-venus-white.png"', 'href="../icon-venus-white.png"', 2)
		.r("<script>\nvar ACC=", start(true) + "<script>\nvar ACC=")
		.all("localStorage.", "DS.", 8)
		.r("e.key!==EK", "e.key!==DS.prefix+EK")
		.r("function load(k){try{", "function load(k){if(k==='fn_url'||k==='fn_secret')return'here';try{") // the "server" is on this phone
	// the default world is the solar system, there is no Dune, and the name is always Orion
		.r("nm:'star',speed:1,star:'planet',bg:'lake'}", "nm:'app',speed:1,star:'system',bg:'system'}")
		.r("return pairUp(Object.assign({},PDEF,o,{accent:accIn(o),acv:2}))", "o=Object.assign({},PDEF,o,{accent:accIn(o),acv:2,nm:'app'});if(o.star==='dune'||o.bg==='dune')o.star=o.bg='system';return o")
		.r("['dune','חולית','dune','dune'],", "")
		.r("  lab(c,'השם באפליקציה');seg(c,'nm',[['star','לפי הכוכב'],['app','תמיד Orion']]);\n", "")
		.r("c=card('טקסט ושם')", "c=card('טקסט')")
		.r("j.src='world-'+w", "j.src='../world-'+w")
		.r("m.src=n==='classic'?classicUrl():n+'.jpg'", "m.src=n==='classic'?classicUrl():'../'+n+'.jpg'")
		.r("var alt=[n+'.jpeg',n+'.JPG',n+'.JPEG'],up={'desert-day':'IMG_2356.jpeg','desert-night':'IMG_2357.jpeg'}[n]", "var alt=['../'+n+'.jpeg','../'+n+'.JPG','../'+n+'.JPEG'],up={'desert-day':'../IMG_2356.jpeg','desert-night':'../IMG_2357.jpeg'}[n]")
		.all("url(orion-ad.jpg)", "url(../orion-ad.jpg)", 2)
		.r("x.src='orion-ad.mp4'", "x.src='../orion-ad.mp4'");
	// what used to go to the server
	c.cut("  var url=load('fn_url'),secret=load('fn_secret');\n  if(!url||!secret) throw", "  if(/^(event_save|event_delete", "  var data=await (await ENGINE).api(Object.assign({tz:Intl.DateTimeFormat().resolvedOptions().timeZone},body));\n")
		.cut("/* chat with live steps: the server sends each step as it happens */", "var tt;function toast(m)", "/* the chat: src/app.js and src/engine/chat.js */\nfunction apiChat(body,onStep){return DEMO.chat(body,onStep)}\n")
		.r("  var out=null;\n  text=(text||'').trim();", "  var out=null;if(DS_EXAMPLE){DEMO.noSend();return null}\n  text=(text||'').trim().slice(0,2000);")
		.r("e.message==='Failed to fetch'?'לא הצלחתי להתחבר לשרת.':'שגיאה: '+e.message", "e.plain?e.message:'שגיאה: '+e.message")
		.r('<textarea id="input" rows="1"', '<textarea id="input" maxlength="2000" rows="1"')
	// pictures only, up to three
		.r('aria-label="צירוף תמונה או מסמך"', 'aria-label="צירוף תמונה"')
		.r("attIn.accept='image/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.ics'", "attIn.accept='image/*'")
		.r("if(att.length>=5){toast('אפשר לצרף עד 5 קבצים בהודעה.')", "if(att.length>=3){toast('אפשר לצרף עד 3 תמונות בהודעה.')")
		.r("  if(att.length+list.length>5){toast('אפשר לצרף עד 5 קבצים בהודעה.');list=list.slice(0,Math.max(0,5-att.length))}", "  if(att.length+list.length>3){toast('אפשר לצרף עד 3 תמונות בהודעה.');list=list.slice(0,Math.max(0,3-att.length))}")
		.r("a.data=shrink(im,1800,.85).split(',')[1]", "[[1500,.8],[1200,.7],[900,.6]].some(function(z){a.data=shrink(im,z[0],z[1]).split(',')[1];return a.data.length<1200000})")
		.cut("  if(f.type==='application/pdf'||ext==='pdf')", "/* what is sent:", "  throw new Error('בגרסת הניסיון אפשר לצרף רק תמונות.')}\n");
	// voice: only the iPhone's own
	c.cut("/* ElevenLabs voice:", "var spk=0;function hush()", "var elStop=null;function elUnlock(){}\n")
		.r("  if(!phone&&useEl()){elSpeak(t,my,force,done,function(rest){speak(rest,done,force,true)});return}\n", "")
		.r("var e0=mk('option','','ElevenLabs (קול טבעי)');e0.value='el';sel.appendChild(e0);", "")
		.cut("  var elB=mk('div');lab(elB,", "  sel.onchange=function(){P.voice=sel.value")
		.r("sel.onchange=function(){P.voice=sel.value;elB.hidden=P.voice!=='el';elWarn=0;saveP()}", "sel.onchange=function(){P.voice=sel.value;saveP()}")
		.r("  hint(c,'הקול של ElevenLabs יורד מהמכסה בחשבון שלך. אם הוא לא זמין, הבוט עובר לבד לקול של האייפון.');}},", "}},");
	// no reminders
	c.cut("  /* reminder */\n", "  /* repeating */")
		.r("rem=x&&x.remind_at?{d:ilDay(x.remind_at),t:ilTime(x.remind_at)}:null,", "")
		.r("function setDue(v){if(rem&&(rem.d===due||!due))rem.d=v||rem.d;", "function setDue(v){")
		.r("rb.classList.toggle('on',!!rem);rb.setAttribute('aria-checked',!!rem);rx.hidden=!rem;if(rem){rd.value=rem.d;rt.value=rem.t}\n", "\n")
		.cut("    rh.textContent=rem&&!load('push_on')", "ws.hidden=rep!=='week';", "    ")
		.r("if(rem&&(!rem.d||!rem.t)){err.textContent='בחר יום ושעה לתזכורת.';return}", "")
		.r("remind_at:rem?rem.d+'T'+rem.t+':00':null,", "")
		.r("if(t.remind_at)w.push('⏰ '+(t.due&&ilDay(t.remind_at)!==t.due?tkDay(ilDay(t.remind_at))+' ':'')+tkHour(t.remind_at));", "")
		.cut("function quietT(t){", "/* from a notification or from the home screen */")
		.cut("/* reminder of an event:", "/* manual add / edit / delete */")
		.r("  remF=remField($('evRem'),ev&&ev.reminder!=null?ev.reminder:null,ev&&ev.recur);evRemDay();\n", "")
		.r(",reminder:remF.get()}", "}")
		.r('  <div id="evRem"></div>\n', "")
		.cut("  if(evWhole(e)){row('תזכורת'", "  row('מקום',e.location")
		.cut("  else if(kind==='rem'){var f;", "  else if(kind==='when'){")
		.r("למשל: תזכיר לי לשתות מים, תענה בלי אימוג׳י…", "למשל: לענות בלי אימוג׳י, לקרוא לי בכינוי…");
	// no notifications, Siri or Claude, and no backups on a server
	c.r("['התראות וחיבורים',['nt','sq','cl']],['כללי',['meet','defs','priv','srv']]", "['גרסת הניסיון',['say','show']],['כללי',['meet','defs','priv','srv']]")
		.cut("nt:{t:'התראות',s:function(){", "meet:{t:'הכירו את Orion',d:meet},")
		.cut("priv:{t:'פרטיות, גיבוי ונתונים',s:", "srv:{t:'צ\\'אט וחיבור לשרת',d:", "priv:{t:'פרטיות ונתונים',d:function(){DEMO.dataPage(card(),lockBtn)}},\nsay:{t:'מה דעתך?',go:function(){DEMO.feedback()}},show:{t:DS_EXAMPLE?'לצאת מהדוגמה':'להראות לי דוגמה',go:function(){DEMO.example(!DS_EXAMPLE)}},\n")
		.r("srv:{t:'צ\\'אט וחיבור לשרת',d:", "srv:{t:'צ\\'אט וקוד הזמנה',d:")
		.cut("  function fld(id,label,type,val,ph){", "var PGR=[[", "  DEMO.codePage(c)}}};\n/* the code lock: the same as in the app */\nfunction lockBtn(c){btn(c,P.pin?'🔒 קוד נעילה פעיל (לחץ להסרה)':'🔒 הגדר קוד נעילה',function(){if(P.pin){P.pin='';saveP();build();toast('קוד הנעילה הוסר')}else{$('pin1').value='';$('pin2').value='';$('pinErr').textContent='';$('pinDlg').showModal()}});hint(c,'הנעילה נועלת את המסך במכשיר הזה בלבד. מי ששכח את הקוד מאפס אותו עם קוד ההזמנה.')}\n")
		.r("nt:'<path d=\"M5.5 17v-6a6.5 6.5 0 0 1 13 0v6M3.5 17h17M10.5 20.5h3\"/>',sq:I.mic,cl:'<path d=\"M9 2v5M15 2v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v5\"/>',", "say:'<path d=\"M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.600A8.400 8.400 0 1 1 21 11.500z\"/>',show:'<path d=\"M2 12s3.600-7 10-7 10 7 10 7-3.600 7-10 7-10-7-10-7z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>',")
		.r("if(k==='sum')sumOpen('list');else openPage(k)", "if(k==='sum')sumOpen('list');else if(PG[k].go)PG[k].go();else openPage(k)")
		.r("fresh('rec',recRun);fresh('nt',ntLoad);fresh('sq',sqLoad);fresh('cl',clLoad);fresh('bk',function(){bkLoad().catch(function(){stSet('bk',false)})})}", "fresh('rec',recRun)}")
		.r("['rec','nt','sq','cl','bk'].forEach(function(k){stSet(k,false)})", "")
		.cut("/* while a connection to Claude is being waited for", "/* the round picture:")
		.r("else{list();clWait()}", "else list();")
		.r("clearTimeout(clPoll);$('profScr')", "$('profScr')").r("stAt={},clPoll=null;", "stAt={};")
		.cut("/* notifications: the server decides what to send", "\n/* search", "var IOS=/iP(hone|ad|od)/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;\nfunction ntApp(){return navigator.standalone===true||matchMedia('(display-mode: standalone)').matches}\n")
		.cut("/* a tap on a notification: opens the right screen", "/* PIN setup */", "setTimeout(function(){syncHist(true)},2500);\n" + ask + "\n")
		.r("'venus:'+p));return", "'orion-demo:'+p));return").r("var h=0;p='venus:'+p;", "var h=0;")
		.r('placeholder="סיסמת האפליקציה (APP_SECRET)"', 'placeholder="קוד ההזמנה"')
		.cut("$('lSecOk').onclick=function(){", "document.addEventListener('visibilitychange',function(){if(document.hidden){hiddenAt=Date.now()}", "$('lSecOk').onclick=function(){if(DEMO.isCode($('lSec').value)){P.pin='';saveP();$('lSec').value='';unlock();toast('קוד הנעילה אופס')}else{$('lMsg').textContent='הקוד לא מתאים'}};\n")
		.cut("(function(){var m=/^#go=(cal|exp|home|week|month|task)", "homeSum.refresh();\n})();", inline(code("app.js")) + "\n")
		.r('<input type="file" id="impFile" accept=".json,application/json" hidden>', '<input type="file" id="impFile" accept=".json,application/json" hidden>\n<section id="wel" aria-label="פתיחה" hidden></section>')
		.cut('<dialog id="impDlg">', '<section id="lock"')
	// the video: from the opening screens too, and one line about what the trial does not have
		.r("function meet(){\n", "function meet(to){to=to&&to.appendChild?to:body;\n")
		.r("body.appendChild(box);body.appendChild(mk('div','vdN','הנתונים בסרטון מומצאים'));", "to.appendChild(box);to.appendChild(mk('div','vdN','בגרסת הניסיון אין התראות, Siri ו-Claude'));to.appendChild(mk('div','vdN','הנתונים בסרטון מומצאים'));")
		.r("--h:calc(100vh - 140px", "--h:calc(100vh - 170px").r("--h:calc(100dvh - 140px", "--h:calc(100dvh - 170px")
	// the opening screens come before the opening animation, and empty screens have something to tap
		.r("state='ready';if(!$('lock').classList.contains('on'))start();return}", "state='ready';if(!$('lock').classList.contains('on')&&!window.WELCOME)start();return}")
		.r("function drawCal(){updToday();\n  var b=$('calBody');b.textContent='';", "function drawCal(){updToday();\n  var b=$('calBody');b.textContent='';if(window.DEMO)DEMO.calHint(b);")
		.r("function render(){liveEl=null;", "function render(){if(window.DEMO)setTimeout(DEMO.tips,0);liveEl=null;")
		.r("</style>\n", code("app.css") + "</style>\n");
	let app = c.text().replace("%SERVER%", () => server);
	if (app.includes("%SERVER%")) throw new Error("build: the server address is there twice");
	for (const w of ["localStorage.", "x-app-secret", "APP_SECRET", "serviceWorker", "ElevenLabs", "Notification", "supabase.co/functions/v1/app"]) {
		const left = app.replace(storage, "").indexOf(w);
		if (left >= 0) throw new Error("build: still in the app page: " + w + " ... " + app.replace(storage, "").slice(Math.max(0, left - 100), left + 60));
	}

	// ---------------------------------------------------------------- the expenses screen
	const x = patch("expenses.html");
	x.r('<script type="module">\n', start(false) + '<script type="module">\n')
		.r("from './supabase/functions/app5/money.js?v=1'", `from '${moneyUrl}'`)
		.all("localStorage.", "DS.", 3)
		.r("const defSeps=()=>[{id:'poker',name:'פוקר',icon:'♠️',amount:0}];", "const defSeps=()=>[];")
		.r("m.seps=[{id:'poker',name:'פוקר',icon:'♠️',amount:m.poker||0}];delete m.poker;(m.log||[]).forEach(e=>{if(e.type==='poker'){e.type='sep';e.sepId='poker'}})", "m.seps=[]")
		.r("נושא נפרד חדש (למשל פוקר, חיסכון, השקעות)", "נושא נפרד חדש (למשל תחביב או השקעות)")
		.r(" ${leftCard(weekRow(wk))}\n", " ${hello()}${leftCard(weekRow(wk))}\n")
	// the first savings pot is made here, and a pot can be deleted
		.r("${S.plan&&S.pots?`<section", "${S.plan&&S.pots&&S.pots.length?`<section")
		.r('<div class="mu" style="margin-top:8px">כשנכנס כסף, החיסכון מתחלק לקופות לבד.</div></section>`:\'\'}', '<div class="mu" style="margin-top:8px">${S.plan.base>0||S.plan.pct>0?\'כשנכנס כסף, החיסכון מתחלק לקופות לבד.\':\'כדי שחלק מהכסף שנכנס יעבור לקופות לבד, קובעים סכום בעיפרון שלמעלה.\'}</div><button class="btn g" data-a="newp" style="width:100%;margin-top:12px">＋ קופה</button></section>`:`<section class="card"><h2>🎯 קופות חיסכון</h2><div class="empty" style="padding:6px 0 12px">לחופשה, למחשב חדש או סתם בצד.</div><button class="btn g" data-a="newp" style="width:100%">＋ קופה ראשונה</button></section>`}')
		.r("function potSheet(x){sheet(`<h2>${x.icon} עריכת קופה</h2>", "function potSheet(x,isN){sheet(`<h2>${isN?'קופה חדשה':x.icon+' עריכת קופה'}</h2>")
		.r('value="${x.due||\'\'}">\n <div class="acts"><button class="btn g" data-a="x">ביטול</button>', 'value="${x.due||\'\'}">\n <div class="acts">${isN?\'\':\'<button class="btn d" id="dl" style="flex:.6">מחיקה</button>\'}<button class="btn g" data-a="x">ביטול</button>')
		.r("$('ok').onclick=()=>{const nm=$('pn').value.trim();if(!nm){$('pn').focus();return}x.name=nm;", "if(!isN)$('dl').onclick=()=>confirmSheet(`למחוק את הקופה \"${esc(x.name)}\"?`,()=>dropPot(x),'מחיקה','סך הכסף לא משתנה.');\n $('ok').onclick=()=>{const nm=$('pn').value.trim();if(!nm){$('pn').focus();return}if(isN)addPot(x);x.name=nm;")
		.r(" else if(a==='edp'){", " else if(a==='newp')potSheet({id:uid(),name:'',icon:'🎯',share:0,saved:0,goal:0,due:''},true);\n else if(a==='edp'){")
		.r("function planSheet(){", inline(code("expenses-add.js")) + "function planSheet(){");
	// one export and one import, in the settings: they check the whole file
	x.r("<h2>גיבוי וניהול</h2>", "<h2>ייצוא וניהול</h2>").r('<button class="btn g" data-a="exj">ייצוא JSON</button>', "").r("ייצוא CSV</button>", "ייצוא לטבלה (CSV)</button>")
		.r('<button class="btn g" data-a="imp">ייבוא גיבוי</button>', "").cut("function importFile(e){", "\nfunction sepSheet(x)")
		.r(" else if(a==='exj')dl('expenses-backup-'+S.cur+'.json','application/json',JSON.stringify(S,null,1));\n", "").r("\n else if(a==='imp')$('file').click()});", "});");
	x.r("\n $('file').onchange=importFile}", "}").r('\n <input type="file" id="file" accept=".json,application/json" hidden></section>`', "</section>`");
	const exp = x.text();
	for (const w of ["localStorage.", "פוקר", "poker", "גיבוי", "importFile"]) if (exp.replace(storage, "").includes(w)) throw new Error("build: still in the expenses page: " + w);

	return {
		"index.html": app, "expenses.html": exp,
		"manifest.webmanifest": JSON.stringify({ name: "Orion ניסיון", short_name: "Orion ניסיון", id: "orion-demo", lang: "he", dir: "rtl", start_url: "index.html", scope: "./", display: "standalone", background_color: "#1a182c", theme_color: "#1a182c", icons: [{ src: "../icon-venus-white.png", sizes: "180x180", type: "image/png" }] }, null, 2) + "\n",
	};
}
