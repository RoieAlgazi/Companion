/* The approval screen of the connection to Claude. Supabase Auth sends here with ?authorization_id=, the owner signs in and approves,
   and goes back to Claude with a one-time code. The password and the key of this screen live only in memory: nothing is saved or logged.
   What is written here is public on purpose. The real checks are on the server: ORION_OWNER_ID, the 10 minutes and the return address. */
(function () {
	'use strict';
	if (window.top !== window.self) return; // never inside another site
	var URL_ = 'https://salseekydygotpixjkhu.supabase.co', KEY = 'sb_publishable_l3rutPTljv5CkGRZEBjBXQ_oxczsCz0', BACK = 'https://claude.ai/api/mcp/auth_callback';
	var $ = function (id) { return document.getElementById(id); }, id = new URLSearchParams(location.search).get('authorization_id') || '', token = '', busy = false;
	var AGAIN = ' צריך לחזור ל-Claude וללחוץ שוב על Connect.';
	var SAY = {
		expired: 'הבקשה הזאת כבר לא בתוקף.' + AGAIN,
		other: 'הבקשה הזאת לא הגיעה מ-Claude, ולכן אי אפשר לאשר אותה.',
		user: 'החשבון הזה לא יכול לחבר את Orion.',
		window: 'החיבור עוד לא נפתח. באפליקציה של Orion נכנסים לפרופיל, "חיבור ל-Claude", ולוחצים על "לאפשר חיבור חדש". אחר כך חוזרים לכאן.',
		net: 'אין חיבור לשרת כרגע. אפשר לנסות שוב.',
	};

	function show(what, text, bad) {
		['sign', 'ask', 'again'].forEach(function (x) { $(x).hidden = x !== what; });
		$('what').hidden = !what;
		$('msg').hidden = !text; $('msg').textContent = text || ''; $('msg').className = bad ? 'bad' : '';
	}
	async function call(path, body, method) {
		var h = { apikey: KEY, 'Content-Type': 'application/json' };
		if (token) h.Authorization = 'Bearer ' + token;
		var r = await fetch(URL_ + path, { method: method || 'POST', headers: h, body: body ? JSON.stringify(body) : undefined, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
		return { status: r.status, ok: r.ok, data: await r.json().catch(function () { return {}; }) };
	}
	/* this screen's own sign-in ends as soon as it is not needed. Claude gets a separate one */
	function signOut() {
		if (!token) return Promise.resolve();
		var t = token; token = '';
		return fetch(URL_ + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t }, credentials: 'omit', keepalive: true }).catch(function () {});
	}
	async function stop(why) { await signOut(); show('', SAY[why] || SAY.net, true); }
	async function run(b, fn) {
		if (busy) return;
		busy = true; b.disabled = true;
		try { await fn(); } catch (e) { $('msg').hidden = false; $('msg').className = 'bad'; $('msg').textContent = SAY.net; }
		busy = false; b.disabled = false;
	}

	/* the server says if this may be approved. Only after that the request is opened: with an old approval, opening it would already approve it */
	async function check() {
		var r = await call('/functions/v1/claude/connect', { authorization_id: id });
		if (!r.ok && !r.data.state) throw new Error('server');
		if (r.data.state === 'window') return show('again', SAY.window);
		if (r.data.state !== 'ok') return stop(r.data.state);
		var a = await call('/auth/v1/oauth/authorizations/' + encodeURIComponent(id), null, 'GET');
		if (a.status >= 500 || a.status === 429) throw new Error('server');
		if (!a.ok || !a.data.authorization_id) return stop('expired');
		if (a.data.redirect_uri !== BACK) return stop('other');
		show('ask');
	}
	async function decide(action) {
		var r = await call('/auth/v1/oauth/authorizations/' + encodeURIComponent(id) + '/consent', { action: action }), to = r.data.redirect_url || '';
		if (r.status >= 500 || r.status === 429) throw new Error('server');
		if (!r.ok) return stop('expired');
		if (to.indexOf(BACK + '?') !== 0) return stop('other');
		await signOut();
		show('', action === 'approve' ? 'אושר. חוזרים ל-Claude…' : 'לא אושר. חוזרים ל-Claude…');
		location.replace(to);
	}

	$('sign').addEventListener('submit', function (e) {
		e.preventDefault();
		run(e.submitter || $('sign').querySelector('button'), async function () {
			var r = await call('/auth/v1/token?grant_type=password', { email: $('email').value.trim(), password: $('pass').value });
			if (r.status === 429) return show('sign', 'יותר מדי ניסיונות. צריך לחכות כמה דקות ולנסות שוב.', true);
			if (r.status >= 500) throw new Error('server');
			if (!r.ok || !r.data.access_token) { $('pass').value = ''; return show('sign', 'האימייל או הסיסמה לא נכונים.', true); }
			$('pass').value = ''; token = r.data.access_token;
			show('again', 'בודק…');
			try { await check(); } catch (x) { show('again', SAY.net, true); }
		});
	});
	$('again').addEventListener('click', function () { run(this, check); });
	$('yes').addEventListener('click', function () { run(this, function () { return decide('approve'); }); });
	$('no').addEventListener('click', function () { run(this, function () { return decide('deny'); }); });
	window.addEventListener('pagehide', signOut);

	document.querySelector('main').hidden = false;
	/^[\w-]{10,200}$/.test(id) ? show('sign') : show('', 'המסך הזה נפתח מתוך Claude, כשמחברים אליו את Orion.');
})();
