// The version of the data that is saved on the phone. An update of the trial never deletes what was filled in:
// when the shape of the data changes, raise DATA_VERSION and add a step that gets the old data and returns the new one.
export const DATA_VERSION = 1;
// STEPS[n] turns the data of version n-1 into version n. `d` is { key: string } with every key of the trial
export const STEPS = {
	1: (d) => d, // the first version. Data without a number is taken as it is
};
const VER = "ver", COPY = "before-update";

// store: the trial's own storage (storage.js)
export function migrate(store, steps = STEPS, target = DATA_VERSION) {
	const all = () => Object.fromEntries(store.keys().filter((k) => k !== COPY).map((k) => [k, store.getItem(k)]));
	const put = (d) => { // removes only keys that are not in d, after everything new is written
		for (const [k, v] of Object.entries(d)) if (store.getItem(k) !== v) store.setItem(k, v);
		for (const k of store.keys()) if (k !== COPY && !(k in d)) store.removeItem(k);
	};
	// an update that was cut in the middle: first go back to what was before it
	const left = store.getItem(COPY);
	if (left !== null) {
		try { const c = JSON.parse(left); if (c.done !== true) put(c.data); store.removeItem(COPY); }
		catch { store.removeItem(COPY); }
	}
	const from = Number(store.getItem(VER)) || 0;
	if (from > target) return { newer: true, from, to: target }; // an older page over newer data: nothing may be written
	if (from === target) return { ok: true, from, to: target };
	const old = all();
	if (!Object.keys(old).length) { store.setItem(VER, String(target)); return { ok: true, from, to: target, fresh: true }; }
	try { store.setItem(COPY, JSON.stringify({ from, data: old })); } catch { /* no room for a copy on the phone: it is still held in memory below */ }
	try {
		let d = { ...old };
		for (let v = from + 1; v <= target; v++) {
			if (!steps[v]) throw new Error("missing step " + v);
			d = steps[v]({ ...d }) ?? d;
			for (const [k, x] of Object.entries(d)) if (typeof x !== "string") throw new Error(`step ${v}: ${k} is not text`);
		}
		put({ ...d, [VER]: String(target) });
		try { store.removeItem(COPY); } catch { /* next time */ }
		return { ok: true, from, to: target, moved: true };
	} catch (e) {
		try { put(old); store.removeItem(COPY); } catch { /* the copy stays, and the next opening goes back to it */ }
		return { failed: true, from, to: target, why: String(e?.message ?? e) };
	}
}
