// Made by demo/src/build.mjs from app5's tool list. Do not edit by hand.
// Only descriptions: this function cannot run any of them. The phone checks every field and does the work.
export const DECL = [
	{
		"name": "get_calendar_events",
		"description": "קריאת אירועים בטווח זמן, בשעון מקומי YYYY-MM-DDTHH:MM:00 בלי Z (או תאריך בלבד).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"from": {
					"type": "STRING"
				},
				"to": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"from",
				"to",
				"step"
			]
		}
	},
	{
		"name": "create_calendar_event",
		"description": "יצירת אירוע (בודד או קבוע). זמנים בשעון מקומי YYYY-MM-DDTHH:MM:00 בלי Z ובלי היסט. start_at/end_at הם המופע הראשון. בחר תמיד icon (אימוג'י אחד מתאים) ו-color מתאים לאירוע.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"title": {
					"type": "STRING"
				},
				"start_at": {
					"type": "STRING"
				},
				"end_at": {
					"type": "STRING"
				},
				"location": {
					"type": "STRING"
				},
				"notes": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING",
					"description": "אימוג'י אחד, למשל 🏋️"
				},
				"color": {
					"type": "STRING",
					"description": "purple, blue, orange, green, lavender, red, pink, yellow, teal, gray או hex כמו #5ccb8e"
				},
				"recurrence": {
					"type": "OBJECT",
					"description": "אירוע חוזר. every=כל כמה יחידות, unit=day/week/month, until=תאריך סיום YYYY-MM-DD (בלי until = לתמיד), weekdays=ימים בשבוע (0=ראשון..6=שבת) ליחידת week.",
					"properties": {
						"every": {
							"type": "NUMBER"
						},
						"unit": {
							"type": "STRING"
						},
						"until": {
							"type": "STRING"
						},
						"weekdays": {
							"type": "ARRAY",
							"items": {
								"type": "NUMBER"
							}
						}
					},
					"required": [
						"every",
						"unit"
					]
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"title",
				"start_at",
				"step"
			]
		}
	},
	{
		"name": "update_calendar_event",
		"description": "עדכון אירוע לפי id (בסדרה קבועה מעדכן את כל הסדרה). אפשר לשנות שם, זמן, מקום, הערות, icon, color, recurrence, until (תאריך סיום חדש לסדרה), stop_recurring (להפוך לאירוע בודד).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"id": {
					"type": "STRING"
				},
				"title": {
					"type": "STRING"
				},
				"start_at": {
					"type": "STRING"
				},
				"end_at": {
					"type": "STRING"
				},
				"location": {
					"type": "STRING"
				},
				"notes": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING"
				},
				"color": {
					"type": "STRING"
				},
				"until": {
					"type": "STRING"
				},
				"stop_recurring": {
					"type": "BOOLEAN"
				},
				"recurrence": {
					"type": "OBJECT",
					"properties": {
						"every": {
							"type": "NUMBER"
						},
						"unit": {
							"type": "STRING"
						},
						"until": {
							"type": "STRING"
						},
						"weekdays": {
							"type": "ARRAY",
							"items": {
								"type": "NUMBER"
							}
						}
					},
					"required": [
						"every",
						"unit"
					]
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"id",
				"step"
			]
		}
	},
	{
		"name": "delete_calendar_event",
		"description": "מחיקת אירוע. האפליקציה מציגה למשתמש כפתור אישור, ורק לחיצה עליו מוחקת. באירוע קבוע: בלי only_date נמחקת כל הסדרה, עם only_date (YYYY-MM-DD) מבוטל רק המופע בתאריך הזה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"id": {
					"type": "STRING"
				},
				"only_date": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"id",
				"step"
			]
		}
	},
	{
		"name": "find_free_slots",
		"description": "מחשב חלונות זמן פנויים ביומן. מחזיר לכל יום בטווח את האירועים שלו, האם הוא ריק לגמרי, וחלונות פנויים באורך המבוקש. השתמש בו תמיד כשצריך להציע זמן, לא לנחש מהזיכרון.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"from_date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, תאריך מקומי"
				},
				"to_date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, עד 31 ימים"
				},
				"duration_minutes": {
					"type": "NUMBER",
					"description": "משך הפעילות בדקות"
				},
				"earliest_time": {
					"type": "STRING",
					"description": "HH:MM, תחילת היום האפשרי (ברירת מחדל 08:00)"
				},
				"latest_time": {
					"type": "STRING",
					"description": "HH:MM, סוף היום האפשרי, למשל שעת השינה. אחרי חצות מותר (ברירת מחדל 23:00)"
				},
				"weekdays": {
					"type": "ARRAY",
					"items": {
						"type": "NUMBER"
					},
					"description": "ימים מותרים, 0=ראשון ... 6=שבת. ריק = כל הימים"
				},
				"buffer_minutes": {
					"type": "NUMBER",
					"description": "מרווח לפני/אחרי אירועים, ברירת מחדל 15"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"from_date",
				"to_date",
				"duration_minutes",
				"step"
			]
		}
	},
	{
		"name": "get_budget_summary",
		"description": "סיכום תקציב: כמה נשאר החודש ולמה, הכסף שנכנס, קטגוריות, נושאים נפרדים וסך הכסף. month בפורמט YYYY-MM (ברירת מחדל החודש הנוכחי).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"month": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"step"
			]
		}
	},
	{
		"name": "get_period_summary",
		"description": "סיכום של שבוע (ראשון עד שבת) או של חודש, גם של תקופה שעברה וגם \"עד עכשיו\". אותם מספרים כמו במסך הסיכומים.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"kind": {
					"type": "STRING",
					"description": "week או month"
				},
				"period": {
					"type": "STRING",
					"description": "לחודש: YYYY-MM. לשבוע: תאריך כלשהו בתוך השבוע, YYYY-MM-DD. ריק = התקופה הנוכחית. חודש בלי שנה = הפעם האחרונה שהיה"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"kind",
				"step"
			]
		}
	},
	{
		"name": "check_purchase",
		"description": "בודק אם כדאי לבצע קנייה לפני שקונים. מחשב תקרה, קצב לפי היום בחודש, תקציב שבועי, סך ההוצאות החודש, חיסכון וכסף פנוי, ומחזיר verdict ו-reasons. לא רושם שום הוצאה. חובה לקרוא לו לפני כל המלצה אם לקנות.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"category": {
					"type": "STRING",
					"description": "הקטגוריה הקיימת הכי מתאימה, למשל אוכל להמבורגר"
				},
				"price": {
					"type": "NUMBER",
					"description": "המחיר בשקלים. רק מחיר שהמשתמש אמר, לא ניחוש. אם לא ידוע לא שולחים"
				},
				"alternative_price": {
					"type": "NUMBER",
					"description": "כמה תעלה החלופה, אם יש כזאת והיא לא בחינם"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"category",
				"step"
			]
		}
	},
	{
		"name": "add_expense",
		"description": "עדכון סכום בקטגוריית תקציב. סכום חיובי מוסיף הוצאה, סכום שלילי מוריד/מחזיר סכום (למשל -30 מוריד 30 ש\"ח מהקטגוריה).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"category": {
					"type": "STRING"
				},
				"amount": {
					"type": "NUMBER"
				},
				"account": {
					"type": "STRING",
					"description": "מאיפה או לאן הכסף: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר ביט או מזומן שולחים bit או cash."
				},
				"note": {
					"type": "STRING"
				},
				"month": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"category",
				"amount",
				"step"
			]
		}
	},
	{
		"name": "manage_recurring",
		"description": "הוצאות קבועות: תשלומים שנרשמים לבד כל חודש. list מציג את כולן עם החיוב הבא, create מוסיף (חובה name, amount, day, category), update משנה (סכום חדש חל רק על חודשים שעוד לא נרשמו), pause משהה, resume מחזיר, skip מדלג על חודש אחד, unskip מבטל דילוג, delete מוחק (האפליקציה תבקש אישור בכפתור).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"action": {
					"type": "STRING",
					"description": "list, create, update, pause, resume, skip, unskip או delete"
				},
				"name": {
					"type": "STRING",
					"description": "שם ההוצאה, למשל שכירות"
				},
				"new_name": {
					"type": "STRING",
					"description": "רק בשינוי שם"
				},
				"amount": {
					"type": "NUMBER",
					"description": "רק סכום שהמשתמש אמר, לא ניחוש"
				},
				"day": {
					"type": "NUMBER",
					"description": "היום בחודש, 1 עד 31. רק יום שהמשתמש אמר"
				},
				"category": {
					"type": "STRING",
					"description": "שם מדויק של קטגוריה קיימת"
				},
				"create_category": {
					"type": "BOOLEAN",
					"description": "true רק אחרי שהמשתמש הסכים ליצור קטגוריה חדשה"
				},
				"icon": {
					"type": "STRING",
					"description": "אימוג'י אחד מתאים"
				},
				"account": {
					"type": "STRING",
					"description": "מאיפה או לאן הכסף: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר ביט או מזומן שולחים bit או cash."
				},
				"start": {
					"type": "STRING",
					"description": "YYYY-MM, החודש הראשון. שולחים רק אם המשתמש אמר"
				},
				"month": {
					"type": "STRING",
					"description": "YYYY-MM, רק ל-skip ול-unskip. ברירת מחדל: החיוב הבא"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"action",
				"step"
			]
		}
	},
	{
		"name": "create_category",
		"description": "יצירת קטגוריית תקציב חדשה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING",
					"description": "אימוג'י"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "log_separate",
		"description": "רישום רווח (חיובי) או הפסד (שלילי) בנושא נפרד מהתקציב, כמו תחביב שמכניס ומוציא כסף. הנושא לא נספר כהוצאה בתקציב.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING"
				},
				"amount": {
					"type": "NUMBER"
				},
				"account": {
					"type": "STRING",
					"description": "מאיפה או לאן הכסף: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר ביט או מזומן שולחים bit או cash."
				},
				"note": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"amount",
				"step"
			]
		}
	},
	{
		"name": "manage_separate",
		"description": "ניהול נושאים נפרדים מהתקציב: create (חדש), show (להחזיר למסך), hide (להסתיר, הנתונים נשמרים), delete (מחיקה לצמיתות, האפליקציה תבקש אישור בכפתור).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"action": {
					"type": "STRING"
				},
				"name": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"action",
				"name",
				"step"
			]
		}
	},
	{
		"name": "set_category_cap",
		"description": "קביעת תקרה חודשית לקטגוריה. cap=0 מסיר את התקרה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"category": {
					"type": "STRING"
				},
				"cap": {
					"type": "NUMBER"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"category",
				"cap",
				"step"
			]
		}
	},
	{
		"name": "set_salary",
		"description": "המשכורת של חודש. received=true רק אם המשתמש אמר שהיא כבר נכנסה לחשבון: אז היא מתווספת ליתרה והחיסכון מתחלק לקופות. עד אז היא לא נספרת. קריאה חוזרת מעדכנת רק את ההפרש. כסף אחר שנכנס = manage_money_in.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"amount": {
					"type": "NUMBER"
				},
				"received": {
					"type": "BOOLEAN"
				},
				"month": {
					"type": "STRING",
					"description": "YYYY-MM, ברירת מחדל החודש הנוכחי"
				},
				"date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, מתי נכנסה. רק אם המשתמש אמר"
				},
				"account": {
					"type": "STRING",
					"description": "מאיפה או לאן הכסף: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר ביט או מזומן שולחים bit או cash."
				},
				"already_in_balance": {
					"type": "BOOLEAN",
					"description": "רק אחרי שהכלי ביקש, ולפי מה שהמשתמש ענה"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"amount",
				"received",
				"step"
			]
		}
	},
	{
		"name": "manage_money_in",
		"description": "כסף שנכנס ואינו משכורת: דמי כיס, עבודה מזדמנת, מתנה, מכירה ועוד. add מוסיף (חובה kind ו-amount), list מציג את כל מה שנכנס בחודש, update משנה, delete מוחק (גם משכורת, עם id=salary. האפליקציה תבקש אישור בכפתור). הסכום מתווסף ליתרה של המקום שאליו נכנס.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"action": {
					"type": "STRING",
					"description": "add, list, update או delete"
				},
				"kind": {
					"type": "STRING",
					"enum": [
						"pocket",
						"job",
						"gift",
						"other"
					],
					"description": "pocket=דמי כיס, job=עבודה מזדמנת, gift=מתנה, other=משהו אחר, למשל מכירה. אם אולי זו משכורת, שאל קודם"
				},
				"name": {
					"type": "STRING",
					"description": "שם קצר ממה שהמשתמש אמר, למשל שיעור פרטי. ב-update: שם חדש"
				},
				"amount": {
					"type": "NUMBER",
					"description": "רק סכום שהמשתמש אמר"
				},
				"date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, מתי נכנס. ריק = היום. לא תאריך עתידי"
				},
				"account": {
					"type": "STRING",
					"description": "לאן נכנס: bank (ברירת המחדל), bit או cash. רק אם המשתמש אמר"
				},
				"find": {
					"type": "STRING",
					"description": "ל-update ול-delete: איזה רישום, במילים של המשתמש"
				},
				"id": {
					"type": "STRING",
					"description": "ל-update ול-delete: ה-id מהרשימה, אם הוא ידוע"
				},
				"month": {
					"type": "STRING",
					"description": "YYYY-MM של הרישום. ריק = החודש הנוכחי"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"action",
				"step"
			]
		}
	},
	{
		"name": "update_pot",
		"description": "עדכון קופת חיסכון: change מוסיף (חיובי) או מושך (שלילי) סכום, goal קובע יעד, due קובע תאריך יעד YYYY-MM. הקופות הן חלק מסך הכסף ולכן זה לא משנה אותו.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING"
				},
				"change": {
					"type": "NUMBER"
				},
				"goal": {
					"type": "NUMBER"
				},
				"due": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "set_wallet",
		"description": "הכסף של המשתמש, מחולק לבנק, ביט ומזומן. set קובע יתרה (עם account: של המקום הזה; בלי account: של הסך הכולל), add מוסיף או מוריד סכום ממקום מסוים בלי לרשום הוצאה, hide מסתיר ומפסיק לעדכן.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"action": {
					"type": "STRING",
					"description": "set, add או hide"
				},
				"amount": {
					"type": "NUMBER"
				},
				"account": {
					"type": "STRING",
					"description": "bank, bit או cash"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"action",
				"step"
			]
		}
	},
	{
		"name": "move_money",
		"description": "העברה בין בנק, ביט ומזומן, למשל משיכת מזומן מהבנק. סך הכסף לא משתנה וזו לא הוצאה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"from": {
					"type": "STRING",
					"description": "bank, bit או cash"
				},
				"to": {
					"type": "STRING",
					"description": "bank, bit או cash"
				},
				"amount": {
					"type": "NUMBER"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"from",
				"to",
				"amount",
				"step"
			]
		}
	},
	{
		"name": "reset_month",
		"description": "איפוס כל הוצאות החודש. הכסף שנכנס והמשכורת נשארים. האפליקציה תבקש אישור בכפתור.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"month": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"step"
			]
		}
	},
	{
		"name": "add_task",
		"description": "הוספת משימה: דבר לעשות בלי שעה קבועה (לקנות חלב, להתקשר למוסך). דבר שקורה בשעה מסוימת, כמו אימון או פגישה, הוא create_calendar_event.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"title": {
					"type": "STRING",
					"description": "שם קצר, בלי היום והשעה"
				},
				"due": {
					"type": "STRING",
					"description": "תאריך יעד YYYY-MM-DD. רק אם המשתמש אמר מתי"
				},
				"notes": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING",
					"description": "אימוג'י אחד מתאים"
				},
				"repeat": {
					"type": "STRING",
					"description": "משימה חוזרת: day=כל יום, week=כל שבוע, month=כל חודש. אין אפשרות אחרת"
				},
				"repeat_weekdays": {
					"type": "ARRAY",
					"items": {
						"type": "NUMBER"
					},
					"description": "ל-week: הימים, 0=ראשון ... 6=שבת. אפשר כמה"
				},
				"repeat_month_day": {
					"type": "NUMBER",
					"description": "ל-month: היום בחודש, 1 עד 31. בחודש קצר זה היום האחרון שלו"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"title",
				"step"
			]
		}
	},
	{
		"name": "list_tasks",
		"description": "קריאת המשימות.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"when": {
					"type": "STRING",
					"description": "today=להיום ובאיחור, tomorrow=למחר, week=עד סוף השבוע ובאיחור, late=רק באיחור, all=כל הפתוחות (ברירת המחדל), done=בוצעו ב-30 הימים האחרונים"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"step"
			]
		}
	},
	{
		"name": "update_task",
		"description": "שינוי משימה פתוחה. שולחים רק מה שמשתנה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING",
					"description": "המשימה, במילים שהמשתמש אמר"
				},
				"id": {
					"type": "STRING",
					"description": "רק אם כמה משימות התאימו, שאלת איזו, והמשתמש בחר"
				},
				"due_said": {
					"type": "STRING",
					"description": "YYYY-MM-DD, רק אם המשתמש אמר על איזו משימה מדובר לפי התאריך שלה (\"זאת של מחר\")"
				},
				"new_title": {
					"type": "STRING",
					"description": "רק בשינוי שם"
				},
				"due": {
					"type": "STRING",
					"description": "תאריך יעד חדש YYYY-MM-DD"
				},
				"remove_due": {
					"type": "BOOLEAN",
					"description": "true = בלי תאריך"
				},
				"notes": {
					"type": "STRING"
				},
				"icon": {
					"type": "STRING"
				},
				"repeat": {
					"type": "STRING",
					"description": "משימה חוזרת: day=כל יום, week=כל שבוע, month=כל חודש. אין אפשרות אחרת. none מבטל חזרה"
				},
				"repeat_weekdays": {
					"type": "ARRAY",
					"items": {
						"type": "NUMBER"
					},
					"description": "ל-week: הימים, 0=ראשון ... 6=שבת. אפשר כמה"
				},
				"repeat_month_day": {
					"type": "NUMBER",
					"description": "ל-month: היום בחודש, 1 עד 31. בחודש קצר זה היום האחרון שלו"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "complete_task",
		"description": "סימון משימה כבוצעה. במשימה חוזרת נוצרת הפעם הבאה (next_time).",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING",
					"description": "המשימה, במילים שהמשתמש אמר"
				},
				"id": {
					"type": "STRING",
					"description": "רק אם כמה משימות התאימו, שאלת איזו, והמשתמש בחר"
				},
				"due_said": {
					"type": "STRING",
					"description": "YYYY-MM-DD, רק אם המשתמש אמר על איזו משימה מדובר לפי התאריך שלה (\"זאת של מחר\")"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "reopen_task",
		"description": "החזרת משימה שסומנה כבוצעה לרשימה.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING",
					"description": "המשימה, במילים שהמשתמש אמר"
				},
				"id": {
					"type": "STRING",
					"description": "רק אם כמה משימות התאימו, שאלת איזו, והמשתמש בחר"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "delete_task",
		"description": "מחיקת משימה. האפליקציה מציגה למשתמש כפתור אישור, ורק לחיצה עליו מוחקת. במשימה חוזרת נמחקות גם הפעמים הבאות. דבר שנעשה מסמנים עם complete_task, לא מוחקים.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"name": {
					"type": "STRING",
					"description": "המשימה, במילים שהמשתמש אמר"
				},
				"id": {
					"type": "STRING",
					"description": "רק אם כמה משימות התאימו, שאלת איזו, והמשתמש בחר"
				},
				"due_said": {
					"type": "STRING",
					"description": "YYYY-MM-DD, רק אם המשתמש אמר על איזו משימה מדובר לפי התאריך שלה (\"זאת של מחר\")"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"name",
				"step"
			]
		}
	},
	{
		"name": "search",
		"description": "חיפוש לקריאה בלבד בכל מה ששמור: אירועים (גם מהעבר), משימות (פתוחות ושבוצעו), הוצאות מכל החודשים (לפי שם, קטגוריה, הערה או סכום) ושיחות קודמות. לשאלות כמו \"מתי הייתי אצל הספר?\", \"כמה הוצאתי על דלק מאז אוקטובר?\", \"כמה פעמים הייתי בחדר כושר השנה?\", \"מתי דיברנו על החופשה?\". הספירות והסכומים בתוצאה כבר מחושבים על כל התוצאות.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"query": {
					"type": "STRING",
					"description": "המילים לחיפוש, בלי מילות שאלה, למשל ספר או דלק. ריק = כל מה שיש בתאריכים"
				},
				"also": {
					"type": "ARRAY",
					"items": {
						"type": "STRING"
					},
					"description": "עוד מילים שבהן אותו דבר בדיוק אולי נכתב, למשל תספורת לספר, תדלוק לדלק. לא נושא רחב יותר"
				},
				"kinds": {
					"type": "ARRAY",
					"items": {
						"type": "STRING",
						"enum": [
							"event",
							"task",
							"expense",
							"chat"
						]
					},
					"description": "איפה לחפש: event=יומן, task=משימות, expense=הוצאות וכסף שנכנס, chat=שיחות קודמות. ריק = בכל המקומות"
				},
				"from_date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, היום הראשון. רק אם המשתמש אמר מאיזה תאריך"
				},
				"to_date": {
					"type": "STRING",
					"description": "YYYY-MM-DD, היום האחרון, כולל. רק אם המשתמש אמר עד מתי"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"step"
			]
		}
	},
	{
		"name": "save_memory",
		"description": "שמירת עובדה קבועה על המשתמש לשיחות עתידיות.",
		"parameters": {
			"type": "OBJECT",
			"properties": {
				"text": {
					"type": "STRING"
				},
				"step": {
					"type": "STRING",
					"description": "משפט קצר בעברית שהמשתמש רואה בזמן שאתה עובד: מה אתה בודק או עושה עכשיו ולמה"
				}
			},
			"required": [
				"text",
				"step"
			]
		}
	}
];
export const STEP = {
	"get_calendar_events": "מסתכל ביומן שלך",
	"create_calendar_event": "מוסיף ליומן",
	"update_calendar_event": "מעדכן אירוע ביומן",
	"delete_calendar_event": "מוחק מהיומן",
	"find_free_slots": "מחפש זמן פנוי ביומן",
	"get_budget_summary": "מסתכל על ההוצאות החודש",
	"get_period_summary": "מכין סיכום",
	"check_purchase": "בודק אם הקנייה מתאימה לתקציב",
	"add_expense": "מעדכן את ההוצאות",
	"manage_recurring": "מסתכל על ההוצאות הקבועות",
	"create_category": "יוצר קטגוריה",
	"log_separate": "רושם בנושא נפרד",
	"manage_separate": "מעדכן נושא נפרד",
	"set_category_cap": "מעדכן תקרה",
	"set_salary": "מעדכן משכורת",
	"manage_money_in": "מעדכן כסף שנכנס",
	"update_pot": "מעדכן קופת חיסכון",
	"set_wallet": "מעדכן את סך הכסף",
	"move_money": "מעביר כסף בין המקומות",
	"reset_month": "מאפס את החודש",
	"add_task": "מוסיף משימה",
	"list_tasks": "מסתכל על המשימות",
	"update_task": "מעדכן משימה",
	"complete_task": "מסמן משימה",
	"reopen_task": "מחזיר משימה",
	"delete_task": "מוחק משימה",
	"search": "מחפש",
	"save_memory": "שומר לזיכרון"
};
