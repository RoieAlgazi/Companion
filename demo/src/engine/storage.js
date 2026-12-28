// The trial's own storage. It is the same website as Orion itself, so every name here gets a prefix,
// and nothing here can read, list or delete a key without it.
(function (g) {
	var REAL = "orion-demo:", SHOW = "orion-demo-x:", FLAG = "orion-demo:example";
	var show = false; try { show = sessionStorage.getItem(FLAG) === "1"; } catch (e) { /* private mode */ }
	function make(p) {
		var L = g.localStorage;
		return {
			prefix: p,
			getItem: function (k) { return L.getItem(p + k); },
			setItem: function (k, v) { L.setItem(p + k, String(v)); },
			removeItem: function (k) { L.removeItem(p + k); },
			keys: function () { var o = [], i, k; for (i = 0; i < L.length; i++) { k = L.key(i); if (k.slice(0, p.length) === p) o.push(k.slice(p.length)); } return o; },
			clear: function () { this.keys().forEach(function (k) { L.removeItem(p + k); }); },
		};
	}
	// `DS` is what the app reads and writes: the friend's own data, or the example, which is a separate place
	g.DS_REAL = make(REAL); g.DS_SHOW = make(SHOW); g.DS = show ? g.DS_SHOW : g.DS_REAL; g.DS_EXAMPLE = show;
	g.dsExample = function (on) { try { if (on) sessionStorage.setItem(FLAG, "1"); else sessionStorage.removeItem(FLAG); } catch (e) { return false; } return true; };
})(typeof window === "undefined" ? globalThis : window);
