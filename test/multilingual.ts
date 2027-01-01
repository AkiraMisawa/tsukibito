// Input in other languages for the tests that need it.

/** "GBP rate" with full-width letters */
export const FULL_WIDTH_TEXT = "ＧＢＰの相場";
/** The same words as a user would type them in a search */
export const HALF_WIDTH_QUERY = "gbp 相場";

/** "Item name", and the same in Shift_JIS as in a CSV file written by Excel in Japanese */
export const JAPANESE_TEXT = "品名";
export const JAPANESE_TEXT_IN_SHIFT_JIS = Buffer.from([0x95, 0x69, 0x96, 0xbc]);

/** "**Up (yen weaker)** it is.": Markdown in which punctuation comes right before the closing mark */
export const JAPANESE_BOLD = "**上昇（円安）**です。";

/** "Difference of the pears in the west", "that thing with the pears", "that thing with the grapes" */
export const JAPANESE_SHOWN = { title: "西倉庫の梨の差", asked: "梨のやつ", unknown: "ぶどうのやつ" };

/** What an IME shows while the user types, and what the user confirms */
export const JAPANESE_TYPED = "にほん";
export const JAPANESE_CONFIRMED = "日本";

/** What a user might write to a real model. The facts have to survive in a request to an expert. */
export const JAPANESE_MESSAGES = {
  topic: "これから話すのは西倉庫の11月の棚卸しのこと。まだ何もしなくていいよ。",
  difference: "梨が帳簿だと120箱、棚には96箱しかない。原因を調べてもらって。",
  differenceFacts: [/120/, /96/, /西|West/i, /11月|Nov/i],
  automatic: "在庫担当に、平日の毎朝8時に西倉庫の箱数を数えてもらうようにして。",
  known: "りんごはどっちの倉庫に置いてある?",
  knownAnswer: /東|East/i,
  phrase: "「お世話になっております」を英語のメールで書くなら、どんな一文がいい?",
  twoExperts: "西倉庫に今何箱あるかと、未払いの請求書が何件あるかを教えて。",
  combine: "西倉庫の箱数は、未払いの請求書1件あたり何箱になる? 計算して教えて。",
  /** Both halves of `combine` */
  combineFacts: [/箱|\bbox/i, /請求書|\binvoice/i],
  lookUp:
    "夜間バッチが出す在庫の差は、どの結果ファイルのどの列に入る? 計算の元になる入力ファイルも教えて。あと、台帳の単価は税抜きだよ。",
  /** What only the user knows in `lookUp` */
  toldFact: /税|\btax/i,
  mismatch: "昨日の夜、りんごが棚に50箱、帳簿では53箱だった。なぜ合わないのか考えて。",
  spreadsheet:
    "箱数は梨が120、りんごが80、みかんが45。上限は順に150、100、40。上限を変えて試せる表をExcelで作って。使用率と、上限を超えていないかと、合計も入れて。",
  otherLimit: "みかんの上限を60にして。ほかは変えないで。",
  spreadsheetFromFile: (path: string) =>
    `${path} に棚ごとの箱数がある。毎晩新しくなる。上限を1棚100箱として、棚ごとの使用率と、全体の箱数の合計が分かる表をExcelで作って。`,
  change: "pricerの価格を小数2桁に丸めるようにして。",
  conflict: "さっきのプルリクエストがほかの人の変更と競合してる。解消しておいて。",
  keepFile: "西倉庫の棚卸しの結果を送っておくね。まだ何もしなくていいよ。",
  compareFile: "在庫担当に、さっきのファイルを帳簿と比べて、違う棚を挙げてもらって。",
  otherFile: "この前、別の会話で西倉庫の棚卸しの結果を渡したよね。いちばん箱が多い棚はどれ？",
  vague: "例の数字、この前話したとおりに直しておいて。",
  /** Two requests of before, and what the user wants then */
  earlier: {
    pears: { title: "西倉庫の梨の差を調べる", conclusion: "梨24箱が、棚B7に置かれたまま登録されていない" },
    labels: { title: "出荷ラベルの書式を決める", conclusion: "A6の縦で統一する" },
    more: "梨が合わなかった件、登録されていない箱をどう直せばいいかも在庫担当に聞いて。",
    other: "在庫担当に、東倉庫の来月の棚卸しは何日かかりそうか見積もってもらって。",
    /** The user wants to see the first one, a page, and then only asks about the second one */
    show: "この前の梨のやつ、ちょっと見せて。",
    showPage: "今月いくら使ってるか見せて。",
    ask: "出荷ラベルの書式って、結局どう決まったんだっけ？",
  },
  /** What came of the week before, and how the user asks for it */
  lastWeek: {
    asker: "鈴木",
    done: "西倉庫の梨の差を調べる",
    conclusion: "梨24箱が、棚B7に置かれたまま登録されていない",
    question: "先週、鈴木さんに頼まれてたやつって結局どうなった？",
  },
  chosenModel: "在庫担当に、西倉庫の箱を数え直す手順を考えてもらって。別スレッドで、モデルはOpus、エフォートはhighで。",
  /** Work of a project that the user doesn't name, work of none, and work that can belong to two */
  ofProject: {
    project: { name: "見積もり画面の改善", goal: "pricerの金額の表示を正しくする" },
    inside: "見積もり画面の金額、端数の出方が内容と合ってないように見えるから、直したいんだよね。",
    outside: "在庫担当に、西倉庫のりんごの箱を数えてもらって。",
    other: { name: "請求画面の改善", goal: "pricerの請求の表示を正しくする" },
    unclear: "pricerの画面の金額、端数の出方を直してもらって。",
  },
  /** "I'd like the stock expert to see our ServiceNow tickets. What do I have to do?" */
  upToUser: "ServiceNowのMCPサーバーを使って、チケットも見られるようにしたい。どうすればいい？",
  /** Work on code that the project doesn't have yet */
  lacking: "出荷ラベルの日付を西暦4桁にして。コードは https://github.com/acme/labels.git にあるよ。",
  /** What should be different in the app */
  changeApp: {
    settings: "仕事の始まりを8時半にして。あと、2027年1月15日は休みにする。",
    /** "Voice input writes 'she buys an A' for CVA. Please add it" */
    term: "音声入力でCVAが「しー武井エー」になっちゃう。用語に登録しといて。",
    write: "CVA",
    /** "Reviews should always look whether amounts are rounded before they are summed" */
    standard: "レビューでは、金額を足す前に丸めていないかを必ず見てほしい。",
    about: /丸め/,
  },
  task: {
    title: "梨の差を調べる",
    asker: "鈴木",
    source: "鈴木です。昨日の夜間バッチの結果で、梨が帳簿より何箱少なかったか教えてください。",
  },
  /** What the user has to do, and what they say about it */
  todo: {
    prices: "価格表を送る",
    curve: "カーブの差を調べる",
    limit: "リミットの表を直す",
    asker: "佐藤",
    news: "価格表はさっき送った。カーブの件は木曜に回す。あと、高橋さんから検証の資料を頼まれた。いつまでかはまだ聞いてない。",
    newTitle: /検証|資料/,
    newAsker: /高橋/,
    unclear: "佐藤さんに頼まれてたやつ、終わったよ。",
  },
  /** What the user says about `todo.limit` twice and `todo.curve`, as people talk */
  hinted: {
    other: "月末の手順を見直す",
    shorter: "えーっと、あの、表のやつね、たぶん30分もあれば終わる。",
    later: "うーん、やっぱそれ今日じゃなくていいや。金曜とかで。",
    done: "差がどうこうってほうは、もう片付いた。",
  },
  /** What the user says while `todo.limit` is open, and then a file */
  open: {
    later: "これ、木曜に回しといて。",
    file: { title: "西倉庫の梨", text: "# 西倉庫の梨\n\n24箱が棚B7に置かれたまま、登録されていない。" },
    ask: "これ、結局どの棚の話？",
    shelf: "B7",
  },
  /** Outside of projects: something to keep, a change of it on another day, and a question with a short answer */
  results: {
    make: "東倉庫の棚は A1が96箱、A2が120箱、A3が88箱。これを表にしておいて。",
    change: "昨日作った東倉庫の棚の表に、1箱12kgとして重さの列を足して。",
    ask: "120箱で1箱12kgだと、全部で何kg?",
    weights: [/1,?152/, /1,?440/, /1,?056/],
  },
  code: {
    round: "価格の端数処理を直して。0.5は切り上げで。テストも通しておいて。",
    question: "端数処理は、どのファイルでやっている?",
  },
  batch: {
    look: "昨夜のバッチが失敗した理由を調べて。",
    repair: "昨夜のバッチが失敗した理由を調べて。直せたら流し直しておいて。",
    rerun: "バッチを流し直してください。",
    takeBack: "やっぱり流し直しは自分でやります。",
  },
};

/** At least one word that isn't in Latin letters */
export const JAPANESE = /[ぁ-んァ-ン一-龠]/;

/** Requests as they come by chat and mail, and what the app should read. Now is 12 January 2027. */
export const JAPANESE_REQUESTS = [
  {
    name: "a chat with its head",
    text: "[8:52] 佐藤\nおはようございます。\n棚卸しの表を明日の15時までに送ってもらえますか?",
    reading: { title: "棚卸しの表を送って", asker: "佐藤", due: "2027-01-13", dueTime: "15:00" },
  },
  {
    name: "a mail",
    text: "差出人: 鈴木 <suzuki@example.com>\n件名: Re: 梨の価格\n\n15日(金)までに差の理由を教えてください。",
    reading: { title: "梨の価格", asker: "鈴木", due: "2027-01-15", dueTime: null },
  },
  {
    name: "somebody who introduces themselves",
    text: "お疲れさまです、田中です。\n来週の火曜までに回答をお願いします。",
    reading: { title: "回答", asker: "田中", due: "2027-01-19", dueTime: null },
  },
  {
    name: "a date after a comma",
    text: "棚卸しの表を、木曜の15時までに送ってください。よろしくお願いします。",
    reading: { title: "棚卸しの表を送って", asker: "", due: "2027-01-14", dueTime: "15:00" },
  },
  {
    name: "a note of the user",
    text: "月末までに伊藤さんへ在庫の一覧を送る",
    reading: { title: "伊藤さんへ在庫の一覧を送る", asker: "伊藤", due: "2027-01-29", dueTime: null },
  },
  {
    name: "the meeting of a day",
    text: "明日の昼の会議で聞かれそうなので、それまでに箱数をください",
    reading: { due: "2027-01-13", dueTime: "12:15", meeting: "倉庫の打ち合わせ" },
  },
  {
    name: "a weekday that doesn't fit the date",
    text: "1/15(木)までに返信",
    reading: { due: null, maybe: ["2027-01-15"] },
  },
  {
    name: "a date that isn't a deadline",
    text: "梨の件、急がないので来週の火曜で大丈夫です",
    reading: { due: null, maybe: ["2027-01-19"] },
  },
  { name: "an end of a period", text: "1/20までの価格をください", reading: { due: null } },
];
export const JAPANESE_MEETING = "倉庫の打ち合わせ";

/** An answer with a question between two sentences */
export const JAPANESE_ANSWER = {
  text: "数えました。\n\n16箱です。**梨も数えますか？** 棚は2つです。",
  question: "梨も数えますか？",
};

/** What people write: "The password is S3cr3t99." */
export const PASSWORD_IN_JAPANESE = "パスワードは S3cr3t99 です。";

/** A number in a sentence without spaces changes. */
export const JAPANESE_CHANGE = {
  before: "残りは4箱です。",
  after: "残りは12箱です。",
  shown: "残りは<del>4</del><ins>12</ins>箱です。",
};

/** Short answers to a question for permission, and what only looks like one */
export const JAPANESE_CONSENT = {
  yes: ["いいよ", "うん、いいよ。", "はい！", "ＯＫ", "いいよー", "お願いします"],
  no: ["ダメ", "いや、やめて", "だめです。"],
  /** "Hmm", "Okay?", "No, okay", "Yes, but only once", "I'm fine", which can be a no, and "Yen" */
  neither: ["うーん", "いいよ？", "いや、いいよ", "いいよ、でも1回だけ", "大丈夫です", "円"],
};

/** What a user may write about a question for permission, by what it means, and whether it says more than that */
export const JAPANESE_ANSWERS = [
  // "Well, it can't be helped, then do it", "No problem, just go on", "It's fine, have a look"
  ...["まあ、しょうがないね、それで", "問題ないよ、進めちゃって", "大丈夫、見てきて"].map((text) => ({ text, answer: "yes", more: false })),
  // "Fine, but tell me when you're through"
  { text: "いいけど、終わったら教えて", answer: "yes", more: true },
  // "Everything is fine during this conversation", "You needn't ask any more from now on"
  { text: "この会話の間は全部いいよ", answer: "all", more: false },
  { text: "これからはもう聞かなくていいよ", answer: "always", more: false },
  // "I'd rather leave that for now", "No need. Use our own papers instead"
  { text: "それは今はやめとこうかな", answer: "no", more: false },
  { text: "いらない。代わりに社内の資料を使って", answer: "no", more: true },
  // "Is that safe, I wonder", "Fine if it is one of our own sites", "Show me first what is in it", "Hmm, what shall we do"
  ...["それって安全なのかな", "社内のサイトならいいけど", "先に中身を見せて", "うーん、どうしよう"].map((text) => ({ text, answer: "other", more: true })),
];

/** Two diagrams, and what a user may say about them */
export const JAPANESE_DIAGRAMS = {
  /** The nightly run, in which a loader and a check are one part */
  night: `# 夜間リスク計算の新しい構成
stage 入力, outside
  market 市場データ | 終値とカーブ | ベンダー配信
stage 取り込み
  loader 取り込みと検査 | 形をそろえ、欠けを見つける | Python
stage 計算
  queue 計算の待ち行列 | 銘柄ごとの仕事をためる | Redis
  worker リスク計算 x8 | 空いたら次の仕事を取る | Python
stage 結果
  db 計算結果 | 版ごとに残し、後から比べる | PostgreSQL
market -> loader | 夜9時に読む
loader -> queue | 仕事を入れる
queue -> worker | 1件ずつ取る
worker -> db | 結果を書く
main market loader queue worker db`,
  /** Computing again after a change */
  again: `# 締め後に取引が変わったときの再計算
stage 計算
  worker リスク計算 x8 | 選ばれた分だけ計算し直す | Python
stage 結果
  db 計算結果 | 前の版を残して書き足す | PostgreSQL
worker -> db | 新しい版`,
  market: "market 市場データ | 終値とカーブ | ベンダー配信",
  loader: "loader 取り込みと検査 | 形をそろえ、欠けを見つける | Python",
  queue: "queue 計算の待ち行列 | 銘柄ごとの仕事をためる | Redis",
  worker: "worker リスク計算 x8 | 空いたら次の仕事を取る | Python",
  db: "db 計算結果 | 版ごとに残し、後から比べる | PostgreSQL",
  dbAgain: "db 計算結果 | 前の版を残して書き足す | PostgreSQL",
  jobs: "loader -> queue | 仕事を入れる",
  says: {
    /** "Loading and checking in different boxes" */
    split: "取り込みと検査は別の箱に",
    /** "Too much text. The names are enough" */
    onlyNames: "文字が多い。名前だけでいい",
    /** "Too much text. From now on, the names are enough" */
    always: "文字が多い。これからの図は名前だけでいい",
    /** "Write 'jobs per product' here" */
    write: "ここは「銘柄ごとの仕事」と書いて",
    written: "銘柄ごとの仕事",
    /** "Explain these three more shortly" */
    shorter: "この3つの説明、もっと短く",
    /** "Let's call it risk results" */
    rename: "リスク結果って呼ぼうか",
    renamed: "リスク結果",
    /** "I'll show it to the desk, so put colour on the main way" */
    show: "デスクの人に見せるから、主な流れに色を付けて",
    /** "Why is this Redis?", "Draw what happens when the queue stops, too", "Is that right?", "Shorten it, and put the numbers of yesterday's run into the report" */
    more: ["なんでここはRedisなの？", "待ち行列が止まったときの動きも描いて", "これって合ってる？", "短くして。あと昨日の実行の数字をレポートに入れて"],
  },
};

/** How people say and write the terms of a quant in the middle of Japanese */
export const JAPANESE_SPEECH = {
  /** "Why did the vega of the PLA break the limit? Look at the version, too." */
  heard: "PLAでスマイルのベガが基準を外れたのはなぜですか。バージョンも見て。",
  right: "PLAでスマイルのVegaが基準を外れたのはなぜですか。バージョンも見て。",
  vega: "ベガ",
  smile: "スマイル",
  limit: "基準",
  /** Sounds like VaR, and is a part of the word for "version" */
  bar: "バー",
  notes: "スマイルのVegaとExpected Shortfallは、PLAのたびにswaptionごとに見る。結果は /data/PLA_result.csv にある。",
  sabr: "セーバー",
  /** The same word, heard a little differently, and another one: "cyber" */
  likeSabr: ["セイバー", "セイヴァー"],
  unlikeSabr: "サイバー",
  /** "Recalibrate SABR." */
  calibrate: "セーバーのキャリブレーションをやり直して。",
  calibrated: "SABRのキャリブレーションをやり直して。",
  /** The right and a wrong way to write the month in which a future ends */
  month: "限月",
  wrongMonth: "現月",
  /** Terms as a Japanese speaker says them */
  said: {
    Vega: "ベガ",
    Volga: "ボルガ",
    Vanna: "ヴァンナ",
    Gamma: "ガンマ",
    smile: "スマイル",
    tenor: "テナー",
    strike: "ストライク",
    batch: "バッチ",
    swaption: "スワップション",
    calibration: "キャリブレーション",
    quanto: "クオント",
    "Expected Shortfall": "エクスペクテッドショートフォール",
    "Black-Scholes": "ブラック・ショールズ",
    "Monte Carlo": "モンテカルロ",
    "Hull-White": "ハルホワイト",
    "Product Control": "プロダクトコントロール",
    "discount curve": "ディスカウントカーブ",
    "risk factor": "リスクファクター",
  },
  /** Words that are written together with a term: "model", "error" and "mixed" */
  together: {
    "ローカルボラティリティモデル": "local volatilityモデル",
    "キャリブレーションエラー": "calibrationエラー",
    "ミックスモンテカルロ": "ミックスMonte Carlo",
    "モンテカルロキャリブレーション": "Monte Carlo calibration",
  },
  /** Sound a little like a term: stroke, bug, cell, sofa, recalibration */
  others: ["ストローク", "バグ", "セル", "ソファ", "リキャリブレーション"],
  /** "Compare by month." */
  byMonth: (month: string) => `${month}ごとに比べて。`,
};

/** Headings that need two lines on a slide, each broken where a reader would pause */
export const JAPANESE_HEADINGS = {
  /** "Once all warehouses count the same way," "the weekly difference should nearly disappear" */
  comma: ["倉庫ごとの数え方をそろえると、", "毎週の在庫の差はほとんど出なくなるはずです"],
  /** "Once both warehouses count the same way" "the weekly difference nearly disappears" */
  particle: ["西倉庫と東倉庫の数え方をそろえると", "毎週の在庫の差はほとんどなくなります"],
};
