# Poomsae Scoring

Poomsae scoring for domestic open tournaments and practice. The host's PC runs the event and adds up the scores; judges score on their own phones or tablets. In the venue, judges open the scoring page from a QR code over the host's Wi-Fi router, with nothing to install. Online, judges anywhere score each performance from its YouTube video, through a link to the host's PC. Practice mode lets any number of people score along with an official stream and see how they compare with the official panel.

Not a World Taekwondo product and not for WT-recognized events. Scoring follows the WT Poomsae Competition Rules; how an event runs is up to its organizer. Keep paper score sheets as a backup. MIT licensed (see `LICENSE`).

Sister project of [Scoring Test](https://github.com/daisuke4962/scoring-test) (kyorugi), from which the server, the installer and the online link are taken.

## Status

The venue mode is done:

- The scoring arithmetic.
- One athlete at a time from start to result. Judges join from the QR code and the host approves each phone once. The host fills the panel's seats (3, 5 or 7 judges), calls the athlete, waits for every seat to be ready and starts. Judges score on their phones (deductions while watching, then the three presentation items) and send after a check screen. The result appears on the host screen and the results screen once every seat has sent.
- Running the day. The host enters the tournament and its categories: one or two poomsae, the athletes (typed, or pasted from a spreadsheet), and the order (each athlete performs both in a row, or everyone performs the first and then the second), drawn by lot if wanted. The next athlete is offered for calling. The host keeps the recorder's timer from Shi-jak to Ba-ro (over the time limit ticks the time deduction, which the host can untick) and the boundary exits. Each category is ranked on the average of its poomsae (or the sum) with the Art. 18 tie-breaks; athletes still level can be set to re-perform, and the re-performance alone then orders them. The ranking can be put on the results screen.
- The record. Everything is written as it happens to one file per tournament (JSON Lines in `data/tournaments`, or `PS_DATA_DIR`), only ever appended to. A restart carries on from it, with the same QR code, so the judges' phones reconnect by themselves. The host can type in a seat's score from a paper sheet when a phone fails, correct a scored performance (each correction is a new revision; the earlier ones stay as the history), or withdraw a score so the athlete performs again. Scores (one row per seat) and rankings export as CSV that Excel opens directly. Phones' keys are kept only as hashes.
- The Windows app. It runs the server and opens the host screen; with a second monitor connected, the results screen goes full screen there by itself. A Windows installer, updated from this repository's releases. The host screen has a short how-to (the 使い方 / How to use button).

- Online mode, with recorded videos. The host turns on Online and sends judges a link (a Cloudflare quick tunnel to the host's PC, so nothing to sign up for and nothing for judges to install). Each performance gets a YouTube link (unlisted is fine; a start time in the link is honoured). Either Shi-jak starts the video on every phone at once, or each judge presses play after Shi-jak; nobody can pause or rewind it. A phone that reloads mid-performance carries on where it should. The host's screen plays the video too, for the recorder's time and boundary count. Through the link only the judges' page can be reached.

- Practice mode. Switch the host screen to Practice. Anyone approved scores each performance on the same scoring screen, with no seats and no limit on numbers; everyone watches the official stream (or a TV). The host opens the scoring when a performance starts, closes it before the official score shows (a score sent after that is kept, marked), and types the official accuracy and presentation in. Each person's phone shows their difference from the panel and their leaning so far (stricter or more generous); the host sees everyone's, a summary, and the performances furthest off. Only accuracy and presentation are compared. Practice has its own record (`data/practice`), resumes after a restart, and exports as CSV.

- Working with [Court Flow](https://github.com/daisuke4962/court-flow), the HQ app (0.5.0 or later). Paste a Court Flow staff link for a court (each link is for one device: Add device on that court in Court Flow); that court's poomsae categories ranked by score are listed in Court Flow's order and can be read in (athletes and order from Court Flow, the poomsae chosen here). Each athlete's score goes back as soon as all their poomsae are scored, with this app's place where two scores show the same, so Court Flow ranks them as the WT tie-breaks (and any re-performance) decided. Corrections go too; scores made while Court Flow is out of reach go when it answers. Optional: without it, nothing changes.

Download: https://github.com/daisuke4962/poomsae-scoring/releases/latest (the `.exe` only).

## Using it at a tournament

The host screen's How to use button shows the same steps.

1. **Before the day.** Install Poomsae Scoring on the host PC (`PoomsaeScoring-Setup-<version>.exe` from [the releases](https://github.com/daisuke4962/poomsae-scoring/releases/latest); Windows may warn that the publisher is unknown: More info, then Run anyway). Enter the tournament name and the categories. Athletes can be pasted from a spreadsheet; the order can be drawn by lot.
2. **At the venue.** Switch on the Wi-Fi router and connect the PC to it. No internet is needed, but the router's client isolation (privacy separator) must be off. Connect the results monitor; the results screen goes full screen on it (or menu: Results screen; F11 or Esc toggles full screen). Judges join the Wi-Fi, scan the QR code and enter their name; approve each one, then fill the panel's seats. Ask the judges to turn off auto-lock.
3. **Each performance.** Call the athlete, press Shi-jak when every seat is ready, Ba-ro when the performance ends. Over the time limit takes 0.3 by itself; count boundary exits with +. The result shows once every seat has sent.
4. **When something goes wrong.** A phone fails: the judge scores on paper and you type it in for that seat. A wrong score: Correct, in the category's order list (every correction stays in the history), or withdraw it so the athlete performs again. The PC stops: start the app again; it carries on and the phones reconnect. Level on every count: set a re-performance on the Ranking tab.
5. **Online.** Put each performance on YouTube (unlisted is fine) and paste its link on the category's Videos tab, one by one or many at once in performing order. Choose Online under Judges join here; after 5 to 20 seconds a link and QR code appear. Send the link to the judges: it changes every time Online is turned on and stops when the app closes. Under Video playback, choose whether the host starts it for all at Shi-jak or each judge plays it. A phone that will not start the video asks its judge to press the play button inside it. Streaming the event on YouTube Live instead (a national-team camp, judges abroad)? Paste the stream's link under Judges join here: every approved judge watches it at the top of their phone, in the tournament and in practice, and no per-performance videos are needed. Set the stream to ultra-low latency. Some channels do not allow their streams inside other pages; judges then watch on YouTube and score in the app.
6. **Practice.** Choose Practice at the top of the host screen; judges join as usual, any number. Watch the official stream. When a performance starts, type the athlete if you like and press Open scoring. Press Close before the official score shows, then type the official accuracy and presentation as the stream shows them (2.37, 4.93). To let the room learn from it, turn on Show practice on the results screen, with names hidden if you like. Scores appear there only after the official score is in. Practice (CSV) takes it home. After restarting the app, choose Practice again; what was scored is still there.
7. **Afterwards.** Export Scores (CSV) and Ranking (CSV). The record also stays in the record folder (menu), `%APPDATA%\Poomsae Scoring\data\tournaments`. For the next event, Start a new tournament; the earlier file stays.
8. **With Court Flow (HQ).** Where HQ runs [Court Flow](https://github.com/daisuke4962/court-flow) (0.5.0 or later), there is no need to type the athletes in. In Court Flow, open Devices and screens and press Add device on this court (each link is for one device; the court's tablet keeps its own), then copy the new link under its QR code; paste it in the Court Flow card on the host screen and press Connect (the PCs on the venue's Wi-Fi, or the same PC). Court Flow registers this PC and says which court it is. This court's poomsae categories ranked by score appear; Read in one and choose its poomsae. Score as usual: each athlete's score goes to Court Flow once all their poomsae are scored, with this app's place where scores show the same; corrections go too. While Court Flow is out of reach the card says so, and the scores go when it answers. Court Flow takes scores only once HQ has locked the draw, and not at all if its results are set to HQ only. A withdrawal at HQ before the category starts: Read again. After it starts: carry on without calling them. Poomsae brackets and cut-offs are not linked; HQ enters those in Court Flow.

### 大会での使い方

ホスト画面の「使い方」ボタンでも同じ手順が見られます。

1. **前日までに**　ホストのパソコンに Poomsae Scoring を入れる（[リリース](https://github.com/daisuke4962/poomsae-scoring/releases/latest)の `PoomsaeScoring-Setup-<版>.exe`。「発行元が不明」と出たら「詳細情報」→「実行」）。大会名とカテゴリを登録する。選手は Excel から貼り付けられ、順番は抽選もできる。
2. **会場で**　Wi-Fiルータの電源を入れ、パソコンをつなぐ。インターネットは要らないが、ルータのプライバシーセパレーター（端末同士の通信を止める機能）は切っておく。結果用のモニターをつなぐと結果画面が全画面で出る（メニューの「結果画面」でも出せる。F11 か Esc で全画面の切り替え）。審判は Wi-Fi につなぎ、QR コードを読み取って名前を入れる。一人ずつ「承認」して、パネルの席に入れる。スマホの自動ロックは切ってもらう。
3. **演技ごとに**　選手を「呼ぶ」。全員が準備OKなら「Shi-jak」、演技が終わったら「Ba-ro」。制限時間を超えると自動で −0.3、場外は ＋ で数える。全員が送ると結果が出る。
4. **困ったとき**　スマホが動かない：紙に採点してもらい、その席を「紙から入力」。点数の誤り：カテゴリの演技順の「訂正」（直した記録は履歴に残る）、演技をやり直すなら「この点数を取り消す」。パソコンが止まった：アプリを起動し直せば続きから始まり、スマホもつながり直す。すべてで同点：順位タブの「再演技を組む」。
5. **オンライン**　演技ごとの動画を YouTube に上げ（限定公開でよい）、カテゴリの「動画」タブにリンクを貼る（1つずつでも、演技の順にまとめてでも）。「審判の参加」で「オンライン」を選ぶと、5〜20 秒でリンクと QR コードが出る。リンクを審判に送る。リンクはオンラインにするたびに変わり、アプリを閉じると使えなくなる。「動画の再生」で、Shi-jak でホストが一斉に再生するか、各自で再生するかを選ぶ。動画が始まらないスマホには、動画の再生ボタンを押すよう出る。YouTube でライブ配信するなら（代表合宿、海外の審判など）、「審判の参加」の下にライブのリンクを貼る。承認した審判全員のスマホの上にライブが映り（大会でも練習でも）、演技ごとの動画は要らない。配信は「超低遅延」に。ほかのページでの再生を止めているチャンネルもあり、そのときは YouTube で見ながらアプリで採点する。
6. **練習**　ホスト画面の上の「練習」を選ぶ。審判の参加はいつもどおりで、人数はいくらでも。公式の中継を見ながら、演技が始まったら選手名を入れて（任意）「採点開始」。公式の点が出る前に「締め切り」、出たら公式の正確性と表現を表示どおりに入れる（2.37、4.93）。みんなの勉強に使うなら「練習を結果画面に表示」をオン（名前を隠すこともできる）。点は公式の点を入れてから出る。「練習の記録（CSV）」で持ち帰れる。アプリを起動し直したら、もう一度「練習」を選べば続きから。
7. **終わったら**　「採点の記録（CSV）」と「順位（CSV）」を書き出す。記録はメニューの「記録のフォルダ」（`%APPDATA%\Poomsae Scoring\data\tournaments`）にも残る。次の大会は「新しい大会を始める」。前の大会のファイルは残る。
8. **Court Flow（本部）とつなぐ**　本部が [Court Flow](https://github.com/daisuke4962/court-flow)（0.5.0 以降）を使う大会では、選手を入力しなくてよい。Court Flow の「端末と画面」で、このコートの「端末を追加」を押し（リンクは1つにつき1台。コートのタブレットは自分のリンクのまま使う）、増えた QR コードの下のリンクをコピーし、ホスト画面の「Court Flow（本部）」に貼って「つなぐ」（パソコンは会場の Wi-Fi に。同じパソコンでもよい）。Court Flow がこのパソコンを登録し、どのコートかも決まる。このコートの、点数で順位を付けるプムセの階級が並ぶので、「読み込む」でプムセを選ぶ。あとはいつもどおり採点する。選手のプムセがすべて終わるとその点数が Court Flow に届き、同じ点に見えるときはこのアプリの順位も一緒に届く。訂正も届く。Court Flow とつながらないあいだはそう表示され、点数はつながったときに送る。Court Flow は本部が組み合わせを確定してから点数を受け取り、結果の入力を「本部」だけにしていると受け取らない。始める前に本部で棄権が出たら「読み込み直す」、始めたあとならその選手は呼ばずに進める。プムセのトーナメント形式とカットオフはつながらないので、本部が Court Flow に入れる。

## Trying it

```
npm install
npm run build
npm start
```

(In Windows PowerShell, `npm.cmd` instead of `npm`.) Open `http://localhost:8788/` on the host PC. The host and results pages open only on that PC; phones on the same router open the judges' page from the QR code.

Without enough phones, `node apps/server/sim-judges.mjs <session> <count>` stands in for judges (the session is the four-digit number in the QR address). `SIM_DELAY=<ms>` makes them wait before sending; `SIM_SAME=1` gives every performance the same scores, to try a tie; `SIM_SILENT=<n>` makes judge n never send, to try typing a score in.

## The Windows app

`npm run desktop` builds and opens the app from the source. `npm run dist` makes the installer in `apps/desktop/release/upload` (the `.exe`, `latest.yml` and the blockmap); a release is those three files attached to a GitHub release tagged `v<version>`, and installed copies offer the update the next time they start (they ask before downloading). The app is not code-signed. The installer carries Cloudflare's `cloudflared` (Apache License 2.0, its licence beside it) for the online link; `apps/desktop/fetch-cloudflared.mjs` puts a pinned, checksummed copy in `apps/desktop/vendor` (about 55 MB, downloaded once; `npm run dist` runs it first). The video never goes through the tunnel: judges' phones play it from YouTube.

## Scoring

`packages/shared/src/score.ts`, tested by `npm test` (`npm.cmd test` in Windows PowerShell).

| Rule | Where |
|---|---|
| Accuracy starts at 4.0: -0.1 for a minor mistake, -0.3 for a major one, -0.6 for a restart | Art. 15 |
| Presentation: three items, 0.0 to 2.0 each in 0.1 steps | Art. 15 |
| The panel: accuracy and presentation are averaged separately, dropping the single highest and lowest | Art. 16.4 |
| A three-judge panel takes a plain mean by default (a domestic option) | |
| The recorder takes 0.3 off the final score for time, and 0.3 for each boundary exit | Art. 16 |
| Two poomsae in a round are averaged (or added, if the event says so) | Art. 7 |
| Ties: the higher presentation score, then the higher total of every judge's score; still level means a re-performance | Art. 18 |

Every score is an integer count of tenths, and averages stay exact fractions, so rankings never turn on decimal drift or on rounding. Rounding happens only for display: three decimals, half up (7.7666... shows as 7.767).
