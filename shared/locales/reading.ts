import type { Language } from "./index.ts";

/**
 * How people write names, dates and times in messages, as regular expressions. readMessage.ts says
 * what the names of the groups mean. A longer match counts more than a shorter one.
 */
export type ReadingWords = {
  /** Tells that a message is in this language */
  script: string;
  /** What stands between two words */
  edge: string;
  /** How the names of the days begin, from Sunday, and those of the months */
  weekdays: string[];
  months: string[];
  dates: {
    /** Groups `year`, `month` and `date` */
    date: string[];
    /** Two numbers of which either can be the month: groups `one` and `other` */
    unclear: string[];
    /** Only the day of the month: group `date` */
    dayOfMonth: string[];
    today: string[];
    tomorrow: string[];
    dayAfterTomorrow: string[];
    /** Group `count` */
    withinDays: string[];
    /** Group `weekday`. The next one that comes, and those of this and the next weeks */
    weekday: string[];
    weekdayThisWeek: string[];
    weekdayNextWeek: string[];
    weekdayInTwoWeeks: string[];
    /** The end of the working week */
    thisWeek: string[];
    nextWeek: string[];
    endOfMonth: string[];
    endOfNextMonth: string[];
  };
  /** Groups `hour`, `minute`, `half`, `am` and `pm`, or `clockHour` and `clockMinute`, or `noon` */
  time: string;
  /** What makes a date or a time a deadline, in front of it and after it */
  before: string;
  after: string;
  /** What may stand between a date and a time, and the weekday after a date in the group `check` */
  between: string;
  aside: string;
  /** Points back to a date that was named before */
  byThen: string;
  /** Words for a meeting, and how the time of day that it is at can be named */
  meeting: string;
  /** What ties it to its day, as in "tomorrow's meeting" */
  of: string;
  partsOfDay: { morning: string; noon: string; afternoon: string };
  /** Who asked, or for whom it is: group `name` */
  asker: string[];
  /** The lines above a mail */
  mail: { from: string; subject: string; others: string };
  /** Sentences that say nothing about the task */
  greeting: string;
  /** What a title doesn't need: what is left over without the date, and polite phrases */
  leftover: string;
  /** Words that don't tell what a message is about */
  common: string;
};

const LATIN_MONTH =
  "(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const LATIN_DAY = "(?<date>\\d{1,2})(?:st|nd|rd|th)?";
const LATIN_WEEKDAY =
  "(?<weekday>sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)";
const END_OF_DAY = "(?:eod|cob|close of business|end of (?:the )?(?:business )?day)";
const YEAR_FIRST = "(?<year>\\d{4})[-/.](?<month>\\d{1,2})[-/.](?<date>\\d{1,2})";

export const readingWords: Record<Language, ReadingWords> = {
  en: {
    script: "",
    edge: "\\b",
    weekdays: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"],
    months: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
    dates: {
      date: [
        YEAR_FIRST,
        `${LATIN_MONTH} ${LATIN_DAY}(?:,? (?<year>\\d{4}))?(?!\\d)`,
        `${LATIN_DAY} (?:of )?${LATIN_MONTH}(?:,? (?<year>\\d{4}))?`,
      ],
      unclear: ["(?<![\\d/.])(?<one>\\d{1,2})/(?<other>\\d{1,2})(?![\\d/])"],
      dayOfMonth: ["the (?<date>\\d{1,2})(?:st|nd|rd|th)"],
      today: ["today", END_OF_DAY, "tonight"],
      tomorrow: ["tomorrow"],
      dayAfterTomorrow: ["(?:the )?day after tomorrow"],
      withinDays: ["(?:with)?in (?:the next )?(?<count>\\d{1,2}) days"],
      weekday: [LATIN_WEEKDAY],
      weekdayThisWeek: [`this ${LATIN_WEEKDAY}`],
      weekdayNextWeek: [`next ${LATIN_WEEKDAY}`, `${LATIN_WEEKDAY} next week`],
      weekdayInTwoWeeks: [],
      thisWeek: ["(?:the )?end of (?:the |this )?week", "this week"],
      nextWeek: ["(?:the )?end of next week", "next week"],
      endOfMonth: ["(?:the )?end of (?:the |this )?month", "month[- ]end"],
      endOfNextMonth: ["(?:the )?end of next month"],
    },
    time: "(?:(?<hour>\\d{1,2})(?::(?<minute>\\d{2}))? ?(?:(?<am>am|a\\.m)|(?<pm>pm|p\\.m))|(?<clockHour>\\d{1,2}):(?<clockMinute>\\d{2})|(?<noon>noon|midday))",
    before: `(?:(?:by|before|until|till|due(?: on| by)?|no later than|deadline(?: is|:)?) (?:${END_OF_DAY} (?:on )?)?|${END_OF_DAY} (?:on )?)`,
    after: `(?: ${END_OF_DAY}| at the latest)`,
    between: ",? (?:at |on )?",
    aside: "",
    byThen: "(?:by|before) (?:then|that)",
    meeting: "meeting|call|review|committee",
    of: "'s",
    partsOfDay: { morning: "morning", noon: "noon|lunch|midday", afternoon: "afternoon" },
    asker: [
      "^(?:(?:[Hh]i|[Hh]ello|[Hh]ey)\\b[^.!?\\n]{0,20}?[,.!]?\\s*)?[Tt]his is (?<name>[A-Z]\\p{Ll}[\\p{L}'-]*)\\b",
      "\\b(?:[Ff]rom|[Ff]or|asked by) (?<name>(?!The |A )[A-Z]\\p{Ll}[\\p{L}'-]*(?: [A-Z]\\p{Ll}[\\p{L}'-]*)?)",
      "(?:^|[.!?] )(?<name>(?!The |It |They |We |He |She )[A-Z]\\p{Ll}[\\p{L}'-]*) (?:asks|asked|needs|wants)",
    ],
    mail: { from: "from", subject: "subject", others: "to|cc|date|sent|importance" },
    greeting:
      "^(?:(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\\b[^.!?]{0,20}|this is \\w+(?: (?:from|in|at) [^.!?]{1,30})?|thanks[^.!?]*|thank you[^.!?]*|hope you[^.!?]*)$",
    leftover: "^(?:[\\s,:;-]|(?:please|pls|can you|could you|would you)\\s)+",
    common:
      "a about after again all also an and any are as ask at back be because been before but by can change check could create data day did do does doe done each end explain expert file find first for from get give go had has have hello help here hi how if in into is it its just know last let like list look make many may me message more most much my need new next no not now number of on one only open or other our out over please prepare question reply request report result review say see send should show so some task team tell than thank that the their them then there these they thing this those time to today tomorrow up update us use user want was we week were what when where which who why will with work would write year yesterday you your morning afternoon evening month meeting monday tuesday wednesday thursday friday saturday sunday",
  },
  ja: {
    script: "[\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Han}]",
    edge: "",
    weekdays: ["日", "月", "火", "水", "木", "金", "土"],
    months: [],
    dates: {
      date: [
        YEAR_FIRST,
        "(?<year>\\d{4})年(?<month>\\d{1,2})月(?<date>\\d{1,2})日",
        "(?<month>\\d{1,2})月(?<date>\\d{1,2})日",
        "(?<![\\d/.])(?<month>\\d{1,2})/(?<date>\\d{1,2})(?![\\d/])",
      ],
      unclear: [],
      dayOfMonth: ["(?<![\\d月])(?<date>\\d{1,2})日(?!間|前|後|以|目|連|分)"],
      today: ["今日", "本日", "EOD", "終業"],
      tomorrow: ["明日(?!以)", "あした", "あす(?=の|中|ま)"],
      dayAfterTomorrow: ["明後日", "あさって"],
      withinDays: ["(?<count>\\d{1,2})日(?=以内)"],
      weekday: ["(?<![\\d月毎])(?<weekday>[日月火水木金土])曜日?"],
      weekdayThisWeek: ["今週の?(?<weekday>[日月火水木金土])(?:曜日?)?(?![\\p{Script=Han}])"],
      weekdayNextWeek: ["(?<!再)来週の?(?<weekday>[日月火水木金土])(?:曜日?)?(?![\\p{Script=Han}])"],
      weekdayInTwoWeeks: ["再来週の?(?<weekday>[日月火水木金土])(?:曜日?)?(?![\\p{Script=Han}])"],
      thisWeek: ["今週末?"],
      nextWeek: ["(?<!再)来週末?"],
      endOfMonth: ["(?<!来)(?:今)?月末", "今月(?=中)"],
      endOfNextMonth: ["来月末", "来月(?=中)"],
    },
    time: "(?:(?:(?<am>午前)|(?<pm>午後))?(?<hour>\\d{1,2})時(?:(?<minute>\\d{1,2})分|(?<half>半))?|(?<clockHour>\\d{1,2})[:：](?<clockMinute>\\d{2})|(?<noon>正午|お?昼(?=まで|迄|に)|午前中))",
    before: "(?:締め?切り?|期限|〆切?|納期)(?:は|が)?[:：]?\\s*",
    after: "(?:\\s*(?:いっぱい|中))?(?:まで(?!の)に?|迄に?|必着|締め?切り?|〆切?|以内)|\\s*(?:中(?!\\p{Script=Han})|いっぱい)",
    between: "\\s*の?\\s*",
    aside: "[(（](?<check>[日月火水木金土])(?:曜日?)?[)）]",
    byThen: "それまで|その前に|その時まで",
    meeting: "会議|会合|ミーティング|打ち?合わ?せ|定例|MTG",
    of: "の",
    partsOfDay: { morning: "朝|午前", noon: "昼|ランチ", afternoon: "午後|夕方" },
    asker: [
      "^(?:(?:おはよう|こんにちは|こんばんは|お疲れ|おつかれ|お世話)[^。、！!\\n]*[。、！!\\s]\\s*)?(?<name>(?!大?至急|緊急|本日|明日|今日|以上)(?:\\p{Script=Han}{1,4}|[\\p{Script=Katakana}ー]{2,10}))(?:です|と申します)(?=[。、！!\\n])",
      "(?<name>(?!皆|客|奥|各)[\\p{Script=Han}\\p{Script=Katakana}ー\\p{Script=Latin}]{1,12})(?:さん|様|氏)(?:から|より|に頼まれ|の依頼|の頼み)",
      "(?<name>(?!皆|客|奥|各)[\\p{Script=Han}\\p{Script=Katakana}ー\\p{Script=Latin}]{1,12})(?:さん|様|氏)(?=[へにとのがはを])",
    ],
    mail: { from: "差出人|送信者|From", subject: "件名|Subject", others: "宛先|送信日時|日時|To|Cc|CC|Date|Sent" },
    greeting:
      "^(?:おはよう.*|こんにちは.*|こんばんは.*|お疲れ.*|おつかれ.*|お世話に.*|いつも.*(?:世話|ありがとう).*|.{1,14}(?:さん|様|と申します)|(?:\\p{Script=Han}{1,4}|[\\p{Script=Katakana}ー]{2,10})です|すみません|恐れ入ります.{0,4}|よろしく.*|宜しく.*|お願い.*)$",
    leftover:
      "^(?:[\\s、,:：]|に|へ|は|を|で|から|より)+|(?<=[をに])、|(?<=[てで])(?:もらえ|頂け|いただけ|くれ|くださ|下さ|ほし|欲し).{0,14}$|(?<=.)[をの]?(?:よろしく|宜しく)?(?:お願い|おねがい|御願い).{0,8}$",
    common:
      "お願い 願い 確認 連絡 対応 送付 送っ 送る 共有 依頼 質問 回答 返事 返信 報告 資料 データ ファイル 結果 作成 作っ 作る 更新 変更 修正 調べ 調べる 教え 教える 見る 見 出し 出す 使う 使っ 行う 必要 場合 内容 件 今日 明日 昨日 本日 今週 来週 先週 今月 来月 先月 午前 午後 朝 昼 月曜 火曜 水曜 木曜 金曜 土曜 日曜 曜日 会議 時間 期限 急ぎ 至急 専門家 担当 仕事 作業 方法 理由 予定 お世話 世話 疲れ 皆さん",
  },
};
