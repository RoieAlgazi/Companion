// A small database on the phone, for the trial version. It answers the same calls that app5 sends to Supabase,
// so app5's own code runs here unchanged. Every table is one key of the trial's own storage (see storage.js).
const now = () => new Date().toISOString();
const iso = (v) => { const t = Date.parse(v); return isNaN(t) ? undefined : new Date(t).toISOString(); };
const TABLES = {
	events: { key: ["id"], cols: "id user_id title start_at end_at location notes recurrence icon color recur reminder created_at", times: ["start_at", "end_at", "created_at"], must: ["title", "start_at"], make: () => ({ id: crypto.randomUUID(), end_at: null, location: null, notes: null, recurrence: null, icon: null, color: null, recur: null, reminder: null, created_at: now() }) },
	tasks: { key: ["id"], cols: "id user_id title due notes icon remind_at armed_at recur done_at next_id created_at updated_at", times: ["remind_at", "armed_at", "done_at", "created_at", "updated_at"], must: ["title"], make: () => { const t = now(); return { id: crypto.randomUUID(), due: null, notes: null, icon: null, remind_at: null, armed_at: t, recur: null, done_at: null, next_id: null, created_at: t, updated_at: t }; } },
	app_state: { key: ["user_id"], cols: "user_id state version updated_at", times: ["updated_at"], must: ["user_id"], make: () => ({ version: 1, updated_at: now() }) },
	chat_messages: { key: ["id"], cols: "id user_id t role text created_at", times: ["t", "created_at"], must: ["id", "t", "role"], make: () => ({ text: "", created_at: now() }) },
	summaries: { key: ["user_id", "kind", "period"], cols: "user_id kind period data marks tip created_at updated_at", times: ["created_at", "updated_at"], must: ["kind", "period"], make: () => ({ data: {}, marks: {}, tip: null, created_at: now(), updated_at: now() }) },
	notify_settings: { key: ["user_id"], cols: "user_id settings meta seen updated_at", times: ["updated_at"], must: [], make: () => ({ settings: {}, meta: {}, seen: null, updated_at: now() }) },
	// not in the trial: backups are the weekly export, and there is no Siri and no phone notifications
	backups: { none: true }, quick_requests: { none: true }, push_subscriptions: { none: true }, push_sent: { none: true },
};
export const tableNames = Object.keys(TABLES).filter((k) => !TABLES[k].none);
const bad = (message, code = "") => ({ data: null, count: null, error: { message, code } });

export function database(store) {
	const read = (t) => {
		const s = store.getItem("db:" + t);
		if (s === null) return [];
		const l = JSON.parse(s); // a broken table must stop the action, never look empty
		if (!Array.isArray(l)) throw new Error("הנתונים השמורים לא קריאים");
		return l;
	};
	const write = (t, l) => store.setItem("db:" + t, JSON.stringify(l));
	const sizeError = (e) => /quota|exceeded/i.test(e?.name + " " + e?.message) ? "אין יותר מקום בטלפון לנתונים של Orion. כדאי למחוק היסטוריית שיחות" : String(e?.message ?? e);

	function tidy(t, row) {
		const T = TABLES[t], cols = T.cols.split(" "), out = {};
		for (const [k, v] of Object.entries(row)) {
			if (v === undefined) continue;
			if (!cols.includes(k)) throw new Error(`column "${k}" of "${t}" does not exist`);
			if (T.times.includes(k) && v !== null) { out[k] = iso(v); if (out[k] === undefined) throw new Error("זמן לא תקין"); }
			else out[k] = v === null ? null : structuredClone(v);
		}
		return out;
	}
	const full = (t, row) => {
		const T = TABLES[t], out = { user_id: "me", ...T.make(), ...tidy(t, row) };
		for (const k of T.must) if (out[k] === null || out[k] === undefined || out[k] === "") throw new Error(`null value in column "${k}"`);
		return out;
	};
	const same = (t, a, b) => TABLES[t].key.every((k) => String(a[k]) === String(b[k]));

	class Query {
		constructor(t) { this.t = t; this.op = "select"; this.f = []; this.sort = []; this.cols = null; }
		select(cols = "*", o = {}) { this.cols = cols; if (o.count) this.count = true; if (o.head) this.head = true; return this; }
		insert(v) { this.op = "insert"; this.v = v; return this; }
		update(v) { this.op = "update"; this.v = v; return this; }
		upsert(v, o = {}) { this.op = "upsert"; this.v = v; this.o = o; return this; }
		delete() { this.op = "delete"; return this; }
		where(k, fn) { this.f.push((r) => fn(r[k] ?? null)); return this; }
		val(k, v) { return TABLES[this.t].times?.includes(k) ? iso(v) ?? v : v; }
		eq(k, v) { const x = this.val(k, v); return this.where(k, (a) => a !== null && String(a) === String(x)); }
		neq(k, v) { const x = this.val(k, v); return this.where(k, (a) => a !== null && String(a) !== String(x)); }
		cmp(k, v, fn) { const x = this.val(k, v); return this.where(k, (a) => a !== null && fn(a < x ? -1 : a > x ? 1 : 0)); }
		gt(k, v) { return this.cmp(k, v, (c) => c > 0); }
		gte(k, v) { return this.cmp(k, v, (c) => c >= 0); }
		lt(k, v) { return this.cmp(k, v, (c) => c < 0); }
		lte(k, v) { return this.cmp(k, v, (c) => c <= 0); }
		is(k, v) { return this.where(k, (a) => a === v); }
		not(k, op, v) { if (op !== "is") throw new Error("not." + op); return this.where(k, (a) => a !== v); }
		in(k, l) { const s = new Set(l.map(String)); return this.where(k, (a) => s.has(String(a))); }
		order(k, o = {}) { this.sort.push([k, o.ascending === false ? -1 : 1]); return this; }
		range(a, b) { this.cut = [a, b + 1]; return this; }
		limit(n) { this.cut = [0, n]; return this; }
		single() { this.one = "single"; return this; }
		maybeSingle() { this.one = "maybe"; return this; }
		then(ok, no) { return Promise.resolve().then(() => { try { return this.run(); } catch (e) { return bad(sizeError(e)); } }).then(ok, no); }
		pick(r) {
			if (!this.cols || this.cols === "*") return structuredClone(r);
			const all = TABLES[this.t].cols.split(" ");
			return structuredClone(Object.fromEntries(this.cols.split(",").map((c) => { c = c.trim(); if (!all.includes(c)) throw new Error(`column "${c}" of "${this.t}" does not exist`); return [c, r[c] ?? null]; })));
		}
		run() {
			const T = TABLES[this.t];
			if (!T) return bad(`relation "${this.t}" does not exist`);
			if (T.none) return { data: this.one ? null : [], count: 0, error: null };
			const all = read(this.t), hit = (r) => this.f.every((f) => f(r));
			let out;
			if (this.op === "select") out = all.filter(hit);
			else if (this.op === "insert" || this.op === "upsert") {
				const list = [].concat(this.v).map((v) => ({ v, r: full(this.t, v) }));
				out = [];
				for (const { v, r } of list) {
					const i = all.findIndex((x) => same(this.t, x, r));
					if (i < 0) { all.push(r); out.push(r); }
					else if (this.op === "insert") return bad("duplicate key value violates unique constraint", "23505");
					else if (!this.o.ignoreDuplicates) { all[i] = { ...all[i], ...tidy(this.t, v) }; out.push(all[i]); }
				}
				if (list.length) write(this.t, all);
			} else {
				if (!this.f.length) return bad(this.op.toUpperCase() + " requires a WHERE clause");
				out = all.filter(hit);
				if (this.op === "delete") { if (out.length) write(this.t, all.filter((r) => !out.includes(r))); }
				else {
					const set = tidy(this.t, this.v);
					for (const k of T.must) if (k in set && (set[k] === null || set[k] === "")) return bad(`null value in column "${k}"`);
					for (const r of out) {
						const was = r.updated_at;
						Object.assign(r, structuredClone(set));
						// two changes in the same millisecond must still look like two changes
						if (set.updated_at && was && r.updated_at <= was) r.updated_at = new Date(Date.parse(was) + 1).toISOString();
					}
					if (out.length) write(this.t, all);
				}
			}
			const count = this.count ? out.length : null;
			if (this.op !== "select" && this.cols === null) return { data: null, count, error: null };
			for (const [k, d] of [...this.sort].reverse()) out = out.map((r, i) => [r, i]).sort((a, b) => { const x = a[0][k] ?? null, y = b[0][k] ?? null; return x === y ? a[1] - b[1] : x === null ? 1 : y === null ? -1 : (x < y ? -1 : 1) * d; }).map((p) => p[0]);
			if (this.cut) out = out.slice(...this.cut);
			if (this.head) return { data: null, count, error: null };
			const data = out.map((r) => this.pick(r));
			if (!this.one) return { data, count, error: null };
			if (data.length === 1) return { data: data[0], count, error: null };
			return !data.length && this.one === "maybe" ? { data: null, count, error: null } : bad("JSON object requested, multiple (or no) rows returned", "PGRST116");
		}
	}

	// the same two steps as the SQL functions in supabase/migrations/20261228100000_tasks.sql
	const RPC = {
		task_done({ p_id, p_seen, p_next }) {
			const l = read("tasks"), t = l.find((x) => x.id === p_id), at = now();
			if (!t || t.done_at || t.updated_at !== iso(p_seen)) return false;
			let n = null;
			if (p_next) { const r = full("tasks", { title: t.title, due: p_next.due, notes: t.notes, icon: t.icon, remind_at: p_next.remind_at, recur: t.recur }); l.push(r); n = r.id; }
			Object.assign(t, { done_at: at, next_id: n, updated_at: at });
			write("tasks", l);
			return true;
		},
		task_reopen({ p_id }) {
			let l = read("tasks"), gone = true;
			const t = l.find((x) => x.id === p_id), at = now();
			if (!t || !t.done_at) return false;
			if (t.next_id) { const n = l.find((x) => x.id === t.next_id && !x.done_at && x.updated_at === x.created_at); gone = !!n; if (n) l = l.filter((x) => x !== n); }
			Object.assign(t, { done_at: null, next_id: null, recur: gone ? t.recur : null, armed_at: at, updated_at: at });
			write("tasks", l);
			return true;
		},
	};
	return {
		check(t, l) { // rows from an imported file
			if (!TABLES[t] || TABLES[t].none || !Array.isArray(l) || l.length > 50000) throw new Error("bad table " + t);
			return l.map((r) => { const x = full(t, r); if (x.user_id !== "me" && t !== "app_state") throw new Error("bad row"); return x; });
		},
		from: (t) => new Query(t),
		rpc: async (name, a) => { try { return RPC[name] ? { data: RPC[name](a), error: null } : bad("function does not exist: " + name); } catch (e) { return bad(sizeError(e)); } },
	};
}
