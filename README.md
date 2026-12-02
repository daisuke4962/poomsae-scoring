# Poomsae Scoring

Poomsae scoring for domestic open tournaments and practice. The host's PC runs the event and adds up the scores; judges score on their own phones or tablets. In the venue, judges open the scoring page from a QR code over the host's Wi-Fi router, with nothing to install. Online mode, for practice alongside official live streams, comes later.

Not a World Taekwondo product and not for WT-recognized events. Scoring follows the WT Poomsae Competition Rules; how an event runs is up to its organizer. Keep paper score sheets as a backup. MIT licensed (see `LICENSE`).

Sister project of [Scoring Test](https://github.com/daisuke4962/scoring-test) (kyorugi), from which the server, the installer and the online link are taken.

## Status

The venue mode is done:

- The scoring arithmetic.
- One athlete at a time from start to result. Judges join from the QR code and the host approves each phone once. The host fills the panel's seats (3, 5 or 7 judges), calls the athlete, waits for every seat to be ready and starts. Judges score on their phones (deductions while watching, then the three presentation items) and send after a check screen. The result appears on the host screen and the results screen once every seat has sent.
- Running the day. The host enters the tournament and its categories: one or two poomsae, the athletes (typed, or pasted from a spreadsheet), and the order (each athlete performs both in a row, or everyone performs the first and then the second), drawn by lot if wanted. The next athlete is offered for calling. The host keeps the recorder's timer from Shi-jak to Ba-ro (over the time limit ticks the time deduction, which the host can untick) and the boundary exits. Each category is ranked on the average of its poomsae (or the sum) with the Art. 18 tie-breaks; athletes still level can be set to re-perform, and the re-performance alone then orders them. The ranking can be put on the results screen.
- The record. Everything is written as it happens to one file per tournament (JSON Lines in `data/tournaments`, or `PS_DATA_DIR`), only ever appended to. A restart carries on from it, with the same QR code, so the judges' phones reconnect by themselves. The host can type in a seat's score from a paper sheet when a phone fails, correct a scored performance (each correction is a new revision; the earlier ones stay as the history), or withdraw a score so the athlete performs again. Scores (one row per seat) and rankings export as CSV that Excel opens directly. Phones' keys are kept only as hashes.
- The Windows app. It runs the server and opens the host screen; with a second monitor connected, the results screen goes full screen there by itself. A Windows installer, updated from this repository's releases. The host screen has a short how-to (the 使い方 / How to use button).

Download: https://github.com/daisuke4962/poomsae-scoring/releases/latest (the `.exe` only). Online mode comes next.

## Using it at a tournament

The host screen's How to use button shows the same steps.

1. **Before the day.** Install Poomsae Scoring on the host PC (`PoomsaeScoring-Setup-<version>.exe` from [the releases](https://github.com/daisuke4962/poomsae-scoring/releases/latest); Windows may warn that the publisher is unknown: More info, then Run anyway). Enter the tournament name and the categories. Athletes can be pasted from a spreadsheet; the order can be drawn by lot.
2. **At the venue.** Switch on the Wi-Fi router and connect the PC to it. No internet is needed, but the router's client isolation (privacy separator) must be off. Connect the results monitor; the results screen goes full screen on it (or menu: Results screen; F11 or Esc toggles full screen). Judges join the Wi-Fi, scan the QR code and enter their name; approve each one, then fill the panel's seats. Ask the judges to turn off auto-lock.
3. **Each performance.** Call the athlete, press Shi-jak when every seat is ready, Ba-ro when the performance ends. Over the time limit takes 0.3 by itself; count boundary exits with +. The result shows once every seat has sent.
4. **When something goes wrong.** A phone fails: the judge scores on paper and you type it in for that seat. A wrong score: Correct, in the category's order list (every correction stays in the history), or withdraw it so the athlete performs again. The PC stops: start the app again; it carries on and the phones reconnect. Level on every count: set a re-performance on the Ranking tab.
5. **Afterwards.** Export Scores (CSV) and Ranking (CSV). The record also stays in the record folder (menu), `%APPDATA%\Poomsae Scoring\data\tournaments`. For the next event, Start a new tournament; the earlier file stays.

### 大会での使い方

ホスト画面の「使い方」ボタンでも同じ手順が見られます。

1. **前日までに**　ホストのパソコンに Poomsae Scoring を入れる（[リリース](https://github.com/daisuke4962/poomsae-scoring/releases/latest)の `PoomsaeScoring-Setup-<版>.exe`。「発行元が不明」と出たら「詳細情報」→「実行」）。大会名とカテゴリを登録する。選手は Excel から貼り付けられ、順番は抽選もできる。
2. **会場で**　Wi-Fiルータの電源を入れ、パソコンをつなぐ。インターネットは要らないが、ルータのプライバシーセパレーター（端末同士の通信を止める機能）は切っておく。結果用のモニターをつなぐと結果画面が全画面で出る（メニューの「結果画面」でも出せる。F11 か Esc で全画面の切り替え）。審判は Wi-Fi につなぎ、QR コードを読み取って名前を入れる。一人ずつ「承認」して、パネルの席に入れる。スマホの自動ロックは切ってもらう。
3. **演技ごとに**　選手を「呼ぶ」。全員が準備OKなら「Shi-jak」、演技が終わったら「Ba-ro」。制限時間を超えると自動で −0.3、場外は ＋ で数える。全員が送ると結果が出る。
4. **困ったとき**　スマホが動かない：紙に採点してもらい、その席を「紙から入力」。点数の誤り：カテゴリの演技順の「訂正」（直した記録は履歴に残る）、演技をやり直すなら「この点数を取り消す」。パソコンが止まった：アプリを起動し直せば続きから始まり、スマホもつながり直す。すべてで同点：順位タブの「再演技を組む」。
5. **終わったら**　「採点の記録（CSV）」と「順位（CSV）」を書き出す。記録はメニューの「記録のフォルダ」（`%APPDATA%\Poomsae Scoring\data\tournaments`）にも残る。次の大会は「新しい大会を始める」。前の大会のファイルは残る。

## Trying it

```
npm install
npm run build
npm start
```

(In Windows PowerShell, `npm.cmd` instead of `npm`.) Open `http://localhost:8788/` on the host PC. The host and results pages open only on that PC; phones on the same router open the judges' page from the QR code.

Without enough phones, `node apps/server/sim-judges.mjs <session> <count>` stands in for judges (the session is the four-digit number in the QR address). `SIM_DELAY=<ms>` makes them wait before sending; `SIM_SAME=1` gives every performance the same scores, to try a tie; `SIM_SILENT=<n>` makes judge n never send, to try typing a score in.

## The Windows app

`npm run desktop` builds and opens the app from the source. `npm run dist` makes the installer in `apps/desktop/release/upload` (the `.exe`, `latest.yml` and the blockmap); a release is those three files attached to a GitHub release tagged `v<version>`, and installed copies offer the update the next time they start (they ask before downloading). The app is not code-signed.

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
