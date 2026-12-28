// Makes supabase/functions/demo/tools.js from app5's tool list: without notifications and reminders,
// and without "confirmed", because in the trial a tap on a button in the app is the only way to delete.
export function trialTools(DECL, STEP) {
	const DROP = new Set(["reminder_minutes", "remind_at", "remove_reminder", "confirmed", "pot_below_zero_confirmed"]);
	const TEXT = {
		update_calendar_event: null,
		delete_calendar_event: "מחיקת אירוע. האפליקציה מציגה למשתמש כפתור אישור, ורק לחיצה עליו מוחקת. באירוע קבוע: בלי only_date נמחקת כל הסדרה, עם only_date (YYYY-MM-DD) מבוטל רק המופע בתאריך הזה.",
		manage_recurring: "הוצאות קבועות: תשלומים שנרשמים לבד כל חודש. list מציג את כולן עם החיוב הבא, create מוסיף (חובה name, amount, day, category), update משנה (סכום חדש חל רק על חודשים שעוד לא נרשמו), pause משהה, resume מחזיר, skip מדלג על חודש אחד, unskip מבטל דילוג, delete מוחק (האפליקציה תבקש אישור בכפתור).",
		log_separate: "רישום רווח (חיובי) או הפסד (שלילי) בנושא נפרד מהתקציב, כמו תחביב שמכניס ומוציא כסף. הנושא לא נספר כהוצאה בתקציב.",
		manage_separate: "ניהול נושאים נפרדים מהתקציב: create (חדש), show (להחזיר למסך), hide (להסתיר, הנתונים נשמרים), delete (מחיקה לצמיתות, האפליקציה תבקש אישור בכפתור).",
		manage_money_in: "כסף שנכנס ואינו משכורת: דמי כיס, עבודה מזדמנת, מתנה, מכירה ועוד. add מוסיף (חובה kind ו-amount), list מציג את כל מה שנכנס בחודש, update משנה, delete מוחק (גם משכורת, עם id=salary. האפליקציה תבקש אישור בכפתור). הסכום מתווסף ליתרה של המקום שאליו נכנס.",
		reset_month: "איפוס כל הוצאות החודש. הכסף שנכנס והמשכורת נשארים. האפליקציה תבקש אישור בכפתור.",
		update_task: "שינוי משימה פתוחה. שולחים רק מה שמשתנה.",
		delete_task: "מחיקת משימה. האפליקציה מציגה למשתמש כפתור אישור, ורק לחיצה עליו מוחקת. במשימה חוזרת נמחקות גם הפעמים הבאות. דבר שנעשה מסמנים עם complete_task, לא מוחקים.",
	};
	const out = [];
	for (const d of structuredClone(DECL)) {
		if (d.name === "manage_notifications") continue;
		if (TEXT[d.name]) d.description = TEXT[d.name];
		const p = d.parameters;
		for (const k of Object.keys(p.properties)) if (DROP.has(k)) delete p.properties[k];
		if (p.required) p.required = p.required.filter((k) => !DROP.has(k));
		out.push(d);
	}
	for (const k of Object.keys(TEXT)) if (!out.some((d) => d.name === k)) throw new Error("tools: " + k + " is gone from app5");
	const step = Object.fromEntries(Object.entries(STEP).filter(([k]) => k !== "manage_notifications")), all = JSON.stringify([out, step]);
	const left = /confirmed|תזכור|התרא|Siri|Claude|ElevenLabs|פוקר|remind/.exec(all);
	if (left) throw new Error("tools: a word that the trial must not have: " + all.slice(Math.max(0, left.index - 80), left.index + 40));
	return "// Made by demo/src/build.mjs from app5's tool list. Do not edit by hand.\n" +
		"// Only descriptions: this function cannot run any of them. The phone checks every field and does the work.\n" +
		"export const DECL = " + JSON.stringify(out, null, "\t") + ";\nexport const STEP = " + JSON.stringify(step, null, "\t") + ";\n";
}
