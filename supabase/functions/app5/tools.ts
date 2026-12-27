// What the bot can do (tool descriptions) and the live steps shown while it works.
// deno-lint-ignore-file no-explicit-any
export const clip = (v: any, n: number) => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);

const S_ = (type: string, description?: string) => ({ type, ...(description ? { description } : {}) });
const fd = (name: string, description: string, props: Record<string, unknown> = {}, required: string[] = []) => ({
	name, description, parameters: { type: "OBJECT", properties: props, ...(required.length ? { required } : {}) },
});
const ACC_DESC = "מאיפה או לאן הכסף: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר ביט או מזומן שולחים bit או cash.";
const REM = S_("NUMBER", "תזכורת: כמה דקות לפני האירוע. 0=בזמן האירוע, 60=שעה, 1440=יום לפני, -1=בלי תזכורת. שולחים רק אם המשתמש ביקש, אחרת חלה ברירת המחדל שלו");
const TASK_NAME = "המשימה, במילים שהמשתמש אמר", TASK_ID = "רק אם כמה משימות התאימו, שאלת איזו, והמשתמש בחר", DUE_SAID = "YYYY-MM-DD, רק אם המשתמש אמר על איזו משימה מדובר לפי התאריך שלה (\"זאת של מחר\")";
const REPEAT = "משימה חוזרת: day=כל יום, week=כל שבוע, month=כל חודש. אין אפשרות אחרת", MONTHDAY = "ל-month: היום בחודש, 1 עד 31. בחודש קצר זה היום האחרון שלו";
const WEEKDAYS = { type: "ARRAY", items: { type: "NUMBER" }, description: "ל-week: הימים, 0=ראשון ... 6=שבת. אפשר כמה" };
export const DECL = [
	fd("get_calendar_events", "קריאת אירועים בטווח זמן, בשעון מקומי YYYY-MM-DDTHH:MM:00 בלי Z (או תאריך בלבד).", { from: S_("STRING"), to: S_("STRING") }, ["from", "to"]),
	fd("create_calendar_event", "יצירת אירוע (בודד או קבוע). זמנים בשעון מקומי YYYY-MM-DDTHH:MM:00 בלי Z ובלי היסט. start_at/end_at הם המופע הראשון. בחר תמיד icon (אימוג'י אחד מתאים) ו-color מתאים לאירוע.", { title: S_("STRING"), start_at: S_("STRING"), end_at: S_("STRING"), location: S_("STRING"), notes: S_("STRING"), icon: S_("STRING", "אימוג'י אחד, למשל 🏋️"), color: S_("STRING", "purple, blue, orange, green, lavender, red, pink, yellow, teal, gray או hex כמו #5ccb8e"), recurrence: { type: "OBJECT", description: "אירוע חוזר. every=כל כמה יחידות, unit=day/week/month, until=תאריך סיום YYYY-MM-DD (בלי until = לתמיד), weekdays=ימים בשבוע (0=ראשון..6=שבת) ליחידת week.", properties: { every: S_("NUMBER"), unit: S_("STRING"), until: S_("STRING"), weekdays: { type: "ARRAY", items: { type: "NUMBER" } } }, required: ["every", "unit"] }, reminder_minutes: REM }, ["title", "start_at"]),
	fd("update_calendar_event", "עדכון אירוע לפי id (בסדרה קבועה מעדכן את כל הסדרה). אפשר לשנות שם, זמן, מקום, הערות, icon, color, recurrence, until (תאריך סיום חדש לסדרה), stop_recurring (להפוך לאירוע בודד).", { id: S_("STRING"), title: S_("STRING"), start_at: S_("STRING"), end_at: S_("STRING"), location: S_("STRING"), notes: S_("STRING"), icon: S_("STRING"), color: S_("STRING"), until: S_("STRING"), stop_recurring: S_("BOOLEAN"), recurrence: { type: "OBJECT", properties: { every: S_("NUMBER"), unit: S_("STRING"), until: S_("STRING"), weekdays: { type: "ARRAY", items: { type: "NUMBER" } } }, required: ["every", "unit"] }, reminder_minutes: REM }, ["id"]),
	fd("delete_calendar_event", "מחיקת אירוע. confirmed=true רק אחרי שהמשתמש אישר במפורש. באירוע קבוע: בלי only_date נמחקת כל הסדרה, עם only_date (YYYY-MM-DD) מבוטל רק המופע בתאריך הזה.", { id: S_("STRING"), confirmed: S_("BOOLEAN"), only_date: S_("STRING") }, ["id", "confirmed"]),
	fd("find_free_slots", "מחשב חלונות זמן פנויים ביומן. מחזיר לכל יום בטווח את האירועים שלו, האם הוא ריק לגמרי, וחלונות פנויים באורך המבוקש. השתמש בו תמיד כשצריך להציע זמן, לא לנחש מהזיכרון.", { from_date: S_("STRING", "YYYY-MM-DD, תאריך מקומי"), to_date: S_("STRING", "YYYY-MM-DD, עד 31 ימים"), duration_minutes: S_("NUMBER", "משך הפעילות בדקות"), earliest_time: S_("STRING", "HH:MM, תחילת היום האפשרי (ברירת מחדל 08:00)"), latest_time: S_("STRING", "HH:MM, סוף היום האפשרי, למשל שעת השינה. אחרי חצות מותר (ברירת מחדל 23:00)"), weekdays: { type: "ARRAY", items: { type: "NUMBER" }, description: "ימים מותרים, 0=ראשון ... 6=שבת. ריק = כל הימים" }, buffer_minutes: S_("NUMBER", "מרווח לפני/אחרי אירועים, ברירת מחדל 15") }, ["from_date", "to_date", "duration_minutes"]),
	fd("get_budget_summary", "סיכום תקציב: כמה נשאר החודש ולמה, הכסף שנכנס, קטגוריות, נושאים נפרדים וסך הכסף. month בפורמט YYYY-MM (ברירת מחדל החודש הנוכחי).", { month: S_("STRING") }),
	fd("get_period_summary", "סיכום של שבוע (ראשון עד שבת) או של חודש, גם של תקופה שעברה וגם \"עד עכשיו\". אותם מספרים כמו במסך הסיכומים.", { kind: S_("STRING", "week או month"), period: S_("STRING", "לחודש: YYYY-MM. לשבוע: תאריך כלשהו בתוך השבוע, YYYY-MM-DD. ריק = התקופה הנוכחית. חודש בלי שנה = הפעם האחרונה שהיה") }, ["kind"]),
	fd("check_purchase", "בודק אם כדאי לבצע קנייה לפני שקונים. מחשב תקרה, קצב לפי היום בחודש, תקציב שבועי, סך ההוצאות החודש, חיסכון וכסף פנוי, ומחזיר verdict ו-reasons. לא רושם שום הוצאה. חובה לקרוא לו לפני כל המלצה אם לקנות.", { category: S_("STRING", "הקטגוריה הקיימת הכי מתאימה, למשל אוכל להמבורגר"), price: S_("NUMBER", "המחיר בשקלים. רק מחיר שהמשתמש אמר, לא ניחוש. אם לא ידוע לא שולחים"), alternative_price: S_("NUMBER", "כמה תעלה החלופה, אם יש כזאת והיא לא בחינם") }, ["category"]),
	fd("add_expense", "עדכון סכום בקטגוריית תקציב. סכום חיובי מוסיף הוצאה, סכום שלילי מוריד/מחזיר סכום (למשל -30 מוריד 30 ש\"ח מהקטגוריה).", { category: S_("STRING"), amount: S_("NUMBER"), account: S_("STRING", ACC_DESC), note: S_("STRING"), month: S_("STRING") }, ["category", "amount"]),
	fd("manage_recurring", "הוצאות קבועות: תשלומים שנרשמים לבד כל חודש. list מציג את כולן עם החיוב הבא, create מוסיף (חובה name, amount, day, category), update משנה (סכום חדש חל רק על חודשים שעוד לא נרשמו), pause משהה, resume מחזיר, skip מדלג על חודש אחד, unskip מבטל דילוג, delete מוחק (דורש confirmed=true אחרי אישור מפורש).", {
		action: S_("STRING", "list, create, update, pause, resume, skip, unskip או delete"), name: S_("STRING", "שם ההוצאה, למשל שכירות"), new_name: S_("STRING", "רק בשינוי שם"),
		amount: S_("NUMBER", "רק סכום שהמשתמש אמר, לא ניחוש"), day: S_("NUMBER", "היום בחודש, 1 עד 31. רק יום שהמשתמש אמר"), category: S_("STRING", "שם מדויק של קטגוריה קיימת"),
		create_category: S_("BOOLEAN", "true רק אחרי שהמשתמש הסכים ליצור קטגוריה חדשה"), icon: S_("STRING", "אימוג'י אחד מתאים"), account: S_("STRING", ACC_DESC),
		start: S_("STRING", "YYYY-MM, החודש הראשון. שולחים רק אם המשתמש אמר"), month: S_("STRING", "YYYY-MM, רק ל-skip ול-unskip. ברירת מחדל: החיוב הבא"), confirmed: S_("BOOLEAN"),
	}, ["action"]),
	fd("create_category", "יצירת קטגוריית תקציב חדשה.", { name: S_("STRING"), icon: S_("STRING", "אימוג'י") }, ["name"]),
	fd("log_separate", "רישום רווח (חיובי) או הפסד (שלילי) בנושא נפרד מהתקציב, כמו פוקר. הנושא לא נספר כהוצאה בתקציב.", { name: S_("STRING"), amount: S_("NUMBER"), account: S_("STRING", ACC_DESC), note: S_("STRING") }, ["name", "amount"]),
	fd("manage_separate", "ניהול נושאים נפרדים מהתקציב: create (חדש), show (להחזיר למסך), hide (להסתיר, הנתונים נשמרים), delete (מחיקה לצמיתות, דורש confirmed=true).", { action: S_("STRING"), name: S_("STRING"), icon: S_("STRING"), confirmed: S_("BOOLEAN") }, ["action", "name"]),
	fd("set_category_cap", "קביעת תקרה חודשית לקטגוריה. cap=0 מסיר את התקרה.", { category: S_("STRING"), cap: S_("NUMBER") }, ["category", "cap"]),
	fd("set_salary", "המשכורת של חודש. received=true רק אם המשתמש אמר שהיא כבר נכנסה לחשבון: אז היא מתווספת ליתרה והחיסכון מתחלק לקופות. עד אז היא לא נספרת. קריאה חוזרת מעדכנת רק את ההפרש. כסף אחר שנכנס = manage_money_in.", { amount: S_("NUMBER"), received: S_("BOOLEAN"), month: S_("STRING", "YYYY-MM, ברירת מחדל החודש הנוכחי"), date: S_("STRING", "YYYY-MM-DD, מתי נכנסה. רק אם המשתמש אמר"), account: S_("STRING", ACC_DESC), already_in_balance: S_("BOOLEAN", "רק אחרי שהכלי ביקש, ולפי מה שהמשתמש ענה"), confirmed: S_("BOOLEAN", "רק אחרי שהכלי הזהיר שקופה תרד מתחת לאפס והמשתמש אישר") }, ["amount", "received"]),
	fd("manage_money_in", "כסף שנכנס ואינו משכורת: דמי כיס, עבודה מזדמנת, מתנה, מכירה ועוד. add מוסיף (חובה kind ו-amount), list מציג את כל מה שנכנס בחודש, update משנה, delete מוחק (גם משכורת, עם id=salary. דורש confirmed=true אחרי אישור מפורש). הסכום מתווסף ליתרה של המקום שאליו נכנס.", {
		action: S_("STRING", "add, list, update או delete"), kind: { type: "STRING", enum: ["pocket", "job", "gift", "other"], description: "pocket=דמי כיס, job=עבודה מזדמנת, gift=מתנה, other=משהו אחר, למשל מכירה. אם אולי זו משכורת, שאל קודם" },
		name: S_("STRING", "שם קצר ממה שהמשתמש אמר, למשל שיעור פרטי. ב-update: שם חדש"), amount: S_("NUMBER", "רק סכום שהמשתמש אמר"), date: S_("STRING", "YYYY-MM-DD, מתי נכנס. ריק = היום. לא תאריך עתידי"), account: S_("STRING", "לאן נכנס: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר"),
		find: S_("STRING", "ל-update ול-delete: איזה רישום, במילים של המשתמש"), id: S_("STRING", "ל-update ול-delete: ה-id מהרשימה, אם הוא ידוע"), month: S_("STRING", "YYYY-MM של הרישום. ריק = החודש הנוכחי"), confirmed: S_("BOOLEAN"), pot_below_zero_confirmed: S_("BOOLEAN", "רק אחרי שהכלי הזהיר והמשתמש אישר"),
	}, ["action"]),
	fd("update_pot", "עדכון קופת חיסכון: change מוסיף (חיובי) או מושך (שלילי) סכום, goal קובע יעד, due קובע תאריך יעד YYYY-MM. הקופות הן חלק מסך הכסף ולכן זה לא משנה אותו.", { name: S_("STRING"), change: S_("NUMBER"), goal: S_("NUMBER"), due: S_("STRING") }, ["name"]),
	fd("set_wallet", "הכסף של המשתמש, מחולק לבנק, ביט ומזומן. set קובע יתרה (עם account: של המקום הזה; בלי account: של הסך הכולל), add מוסיף או מוריד סכום ממקום מסוים בלי לרשום הוצאה, hide מסתיר ומפסיק לעדכן.", { action: S_("STRING", "set, add או hide"), amount: S_("NUMBER"), account: S_("STRING", "bank, bit או cash") }, ["action"]),
	fd("move_money", "העברה בין בנק, ביט ומזומן, למשל משיכת מזומן מהבנק. סך הכסף לא משתנה וזו לא הוצאה.", { from: S_("STRING", "bank, bit או cash"), to: S_("STRING", "bank, bit או cash"), amount: S_("NUMBER") }, ["from", "to", "amount"]),
	fd("reset_month", "איפוס כל הוצאות החודש. הכסף שנכנס והמשכורת נשארים, ואומרים את זה למשתמש כששואלים אותו. confirmed=true רק אחרי אישור שני מפורש מהמשתמש.", { month: S_("STRING"), confirmed: S_("BOOLEAN") }, ["confirmed"]),
	fd("manage_notifications", "התראות לטלפון. get מציג את ההגדרות ואם ההתראות פעילות, update משנה רק את השדות שנשלחו, test שולח עכשיו התראת בדיקה לטלפון. אי אפשר להפעיל או לכבות מכאן את ההתראות במכשיר עצמו: זה רק בפרופיל. תזכורת לאירוע אחד משנים ב-update_calendar_event, ותזכורת למשימה ב-update_task.", {
		action: S_("STRING", "get, update או test"), event_reminders: S_("BOOLEAN", "תזכורות לאירועים"), default_reminder_minutes: S_("NUMBER", "ברירת המחדל לכל האירועים: כמה דקות לפני, 0 עד 1440"),
		budget_percent_alert: S_("BOOLEAN", "התראה כשקטגוריה מגיעה לאחוז שנבחר מהתקרה"), budget_percent: S_("NUMBER", "האחוז, מספר שלם מ-1 עד 99"), budget_over_alert: S_("BOOLEAN", "התראה כשקטגוריה עוברת את התקרה"),
		recurring_expenses: S_("BOOLEAN", "התראה יום לפני הוצאה קבועה"), morning_summary: S_("BOOLEAN", "תקציר בוקר"), morning_time: S_("STRING", "שעת תקציר הבוקר, HH:MM"), morning_tasks: S_("BOOLEAN", "המשימות של היום ואלה שבאיחור בתוך תקציר הבוקר"),
		weekly_summary: S_("BOOLEAN", "סיכום שבועי"), weekly_day: S_("NUMBER", "היום של הסיכום השבועי, 0=ראשון ... 6=שבת"), weekly_time: S_("STRING", "שעת הסיכום השבועי, HH:MM"),
		monthly_summary: S_("BOOLEAN", "סיכום חודשי, ב-1 בחודש"), monthly_time: S_("STRING", "שעת הסיכום החודשי, HH:MM"),
		quiet_from: S_("STRING", "תחילת שעות השקט, HH:MM"), quiet_to: S_("STRING", "סוף שעות השקט, HH:MM"), show_amounts: S_("BOOLEAN", "הצגת סכומים במסך הנעילה"),
	}, ["action"]),
	fd("add_task", "הוספת משימה: דבר לעשות בלי שעה קבועה (לקנות חלב, להתקשר למוסך). דבר שקורה בשעה מסוימת, כמו אימון או פגישה, הוא create_calendar_event.", {
		title: S_("STRING", "שם קצר, בלי היום והשעה"), due: S_("STRING", "תאריך יעד YYYY-MM-DD. רק אם המשתמש אמר מתי"), remind_at: S_("STRING", "תזכורת לטלפון, YYYY-MM-DDTHH:MM:00 בשעון מקומי. רק אם המשתמש ביקש שעה"),
		notes: S_("STRING"), icon: S_("STRING", "אימוג'י אחד מתאים"), repeat: S_("STRING", REPEAT), repeat_weekdays: WEEKDAYS, repeat_month_day: S_("NUMBER", MONTHDAY),
	}, ["title"]),
	fd("list_tasks", "קריאת המשימות.", { when: S_("STRING", "today=להיום ובאיחור, tomorrow=למחר, week=עד סוף השבוע ובאיחור, late=רק באיחור, all=כל הפתוחות (ברירת המחדל), done=בוצעו ב-30 הימים האחרונים") }),
	fd("update_task", "שינוי משימה פתוחה. שולחים רק מה שמשתנה. תאריך חדש מזיז איתו גם את התזכורת.", {
		name: S_("STRING", TASK_NAME), id: S_("STRING", TASK_ID), due_said: S_("STRING", DUE_SAID), new_title: S_("STRING", "רק בשינוי שם"), due: S_("STRING", "תאריך יעד חדש YYYY-MM-DD"), remove_due: S_("BOOLEAN", "true = בלי תאריך"),
		remind_at: S_("STRING", "תזכורת חדשה, YYYY-MM-DDTHH:MM:00 בשעון מקומי"), remove_reminder: S_("BOOLEAN", "true = בלי תזכורת"), notes: S_("STRING"), icon: S_("STRING"), repeat: S_("STRING", REPEAT + ". none מבטל חזרה"), repeat_weekdays: WEEKDAYS, repeat_month_day: S_("NUMBER", MONTHDAY),
	}, ["name"]),
	fd("complete_task", "סימון משימה כבוצעה. במשימה חוזרת נוצרת הפעם הבאה (next_time).", { name: S_("STRING", TASK_NAME), id: S_("STRING", TASK_ID), due_said: S_("STRING", DUE_SAID) }, ["name"]),
	fd("reopen_task", "החזרת משימה שסומנה כבוצעה לרשימה.", { name: S_("STRING", TASK_NAME), id: S_("STRING", TASK_ID) }, ["name"]),
	fd("delete_task", "מחיקת משימה. confirmed=true רק אחרי ששאלת והמשתמש אישר במפורש בהודעה נפרדת. במשימה חוזרת נמחקות גם הפעמים הבאות. דבר שנעשה מסמנים עם complete_task, לא מוחקים.", { name: S_("STRING", TASK_NAME), id: S_("STRING", TASK_ID), due_said: S_("STRING", DUE_SAID), confirmed: S_("BOOLEAN") }, ["name", "confirmed"]),
	fd("search", "חיפוש לקריאה בלבד בכל מה ששמור: אירועים (גם מהעבר), משימות (פתוחות ושבוצעו), הוצאות מכל החודשים (לפי שם, קטגוריה, הערה או סכום) ושיחות קודמות. לשאלות כמו \"מתי הייתי אצל הספר?\", \"כמה הוצאתי על דלק מאז אוקטובר?\", \"כמה פעמים הייתי בחדר כושר השנה?\", \"מתי דיברנו על החופשה?\". הספירות והסכומים בתוצאה כבר מחושבים על כל התוצאות.", {
		query: S_("STRING", "המילים לחיפוש, בלי מילות שאלה, למשל ספר או דלק. ריק = כל מה שיש בתאריכים"),
		also: { type: "ARRAY", items: { type: "STRING" }, description: "עוד מילים שבהן אותו דבר בדיוק אולי נכתב, למשל תספורת לספר, תדלוק לדלק. לא נושא רחב יותר" },
		kinds: { type: "ARRAY", items: { type: "STRING", enum: ["event", "task", "expense", "chat"] }, description: "איפה לחפש: event=יומן, task=משימות, expense=הוצאות וכסף שנכנס, chat=שיחות קודמות. ריק = בכל המקומות" },
		from_date: S_("STRING", "YYYY-MM-DD, היום הראשון. רק אם המשתמש אמר מאיזה תאריך"), to_date: S_("STRING", "YYYY-MM-DD, היום האחרון, כולל. רק אם המשתמש אמר עד מתי"),
	}),
	fd("save_memory", "שמירת עובדה קבועה על המשתמש לשיחות עתידיות.", { text: S_("STRING") }, ["text"]),
];

// ---------- live steps: before each tool the model says in one sentence what it is checking and why ----------
for (const d of DECL as any[]) {
	d.parameters.properties.step = S_("STRING", "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה");
	d.parameters.required = [...(d.parameters.required ?? []), "step"];
}
export const STEP: Record<string, string> = {
	get_calendar_events: "מסתכל ביומן שלך", create_calendar_event: "מוסיף ליומן", update_calendar_event: "מעדכן אירוע ביומן", delete_calendar_event: "מוחק מהיומן",
	find_free_slots: "מחפש זמן פנוי ביומן", get_budget_summary: "מסתכל על ההוצאות החודש", get_period_summary: "מכין סיכום", check_purchase: "בודק אם הקנייה מתאימה לתקציב", add_expense: "מעדכן את ההוצאות",
	manage_recurring: "מסתכל על ההוצאות הקבועות", create_category: "יוצר קטגוריה", log_separate: "רושם בנושא נפרד", manage_separate: "מעדכן נושא נפרד", set_category_cap: "מעדכן תקרה", set_salary: "מעדכן משכורת", manage_money_in: "מעדכן כסף שנכנס",
	update_pot: "מעדכן קופת חיסכון", set_wallet: "מעדכן את סך הכסף", move_money: "מעביר כסף בין המקומות", reset_month: "מאפס את החודש", manage_notifications: "בודק את ההתראות", add_task: "מוסיף משימה", list_tasks: "מסתכל על המשימות", update_task: "מעדכן משימה", complete_task: "מסמן משימה", reopen_task: "מחזיר משימה", delete_task: "מוחק משימה", search: "מחפש", save_memory: "שומר לזיכרון",
};
// what the tool really returned, written by code and not by the model
export function stepResult(name: string, r: any): string {
	if (r?.choices) return r.choices.length > 1 ? "כמה משימות מתאימות" : "צריך לוודא איתך";
	if (r?.error) return /אישור|אישר/.test(r.error) ? "צריך אישור ממך" : "לא הסתדר";
	switch (name) {
		case "get_calendar_events": { const n = r.events.length; return !n ? "אין אירועים" : n === 1 ? "אירוע אחד: " + clip(r.events[0].title, 40) : `${n} אירועים`; }
		case "create_calendar_event": return "נקבע: " + clip(r.created?.title, 40);
		case "update_calendar_event": return "עודכן: " + clip(r.updated?.title, 40);
		case "find_free_slots": { const n = r.days.filter((d: any) => d.free_windows.length).length; return !n ? "אין זמן פנוי מתאים" : n === 1 ? "יום אחד עם זמן פנוי" : `${n} ימים עם זמן פנוי`; }
		case "get_budget_summary": return r.total_spent === undefined ? "אין נתונים לחודש הזה" : `סך ההוצאות: ${r.total_spent} ₪`;
		case "get_period_summary": return `${r.kind === "week" ? "הוצאות השבוע" : "הוצאות החודש"}${r.so_far ? " עד עכשיו" : ""}: ${r.kind === "week" ? r.spent : r.out} ₪`;
		case "check_purchase": {
			const c = r.category, d = r.days_left_after_today;
			return `${c.name}: ${c.spent}${typeof c.cap === "number" ? ` מתוך ${c.cap}` : ""} ₪ · ${d === 0 ? "היום האחרון בחודש" : d === 1 ? "נשאר יום אחד בחודש" : `נשארו ${d} ימים בחודש`}`;
		}
		case "add_expense": return `${r.category}: ${r.category_total}${r.cap ? ` מתוך ${r.cap}` : ""} ₪`;
		case "manage_recurring": return r.items ? (r.items.length === 1 ? "הוצאה קבועה אחת" : `${r.items.length} הוצאות קבועות`) : r.deleted ? "נמחק: " + clip(r.deleted, 40) : `${clip(r.item.name, 40)}: ${r.item.amount} ₪`;
		case "manage_notifications": return r.sent ? "התראת הבדיקה נשלחה" : r.updated ? "ההגדרות נשמרו" : r.active_on_a_phone ? "ההתראות פעילות" : "ההתראות לא פעילות";
		case "add_task": return "נוספה: " + clip(r.added.title, 40);
		case "list_tasks": return !r.count ? "אין משימות" : r.count === 1 ? "משימה אחת" : `${r.count} משימות`;
		case "update_task": return "עודכנה: " + clip(r.updated.title, 40);
		case "complete_task": return "סומנה: " + clip(r.completed.title, 40);
		case "reopen_task": return "הוחזרה: " + clip(r.reopened.title, 40);
		case "delete_task": return "נמחקה: " + clip(r.deleted.title, 40);
		case "search": { const n = (r.events ? r.events.past_count + r.events.upcoming_count : 0) + (r.tasks ? r.tasks.open_count + r.tasks.done_count : 0) + (r.expenses?.count ?? 0) + (r.separate_topics?.count ?? 0) + (r.money_that_came_in?.count ?? 0) + (r.chats?.count ?? 0); return !n ? "לא נמצא" : n === 1 ? "תוצאה אחת" : `${n} תוצאות`; }
		case "set_salary": return `משכורת: ${r.salary} ₪`;
		case "manage_money_in": return r.list ? `נכנסו החודש: ${r.total} ₪` : r.deleted ? `נמחק: ${clip(r.deleted.name, 40)}` : `${clip((r.added ?? r.updated).name, 40)}: ${(r.added ?? r.updated).amount} ₪`;
		case "log_separate": return `${r.name}: ${r.balance} ₪`;
	}
	return "בוצע";
}
