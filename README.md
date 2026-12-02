# Poomsae Scoring

Poomsae scoring for domestic open tournaments and practice. The host's PC runs the event and adds up the scores; judges score on their own phones or tablets. In the venue, judges open the scoring page from a QR code over the host's Wi-Fi router, with nothing to install. Online mode, for practice alongside official live streams, comes later.

Not a World Taekwondo product and not for WT-recognized events. Scoring follows the WT Poomsae Competition Rules; how an event runs is up to its organizer. Keep paper score sheets as a backup. MIT licensed (see `LICENSE`).

Sister project of [Scoring Test](https://github.com/daisuke4962/scoring-test) (kyorugi), from which the server, the installer and the online link are taken.

## Status

Building the venue mode. Done so far:

- The scoring arithmetic.
- One athlete at a time from start to result. Judges join from the QR code and the host approves each phone once. The host fills the panel's seats (3, 5 or 7 judges), sends the athlete, waits for every seat to be ready and starts. Judges score on their phones (deductions while watching, then the three presentation items) and send after a check screen. The result appears on the host screen and the results screen once every seat has sent.

Still to come: categories and the athlete order, the recorder's deductions, ranking, records and CSV, and the installer.

## Trying it

```
npm install
npm run build
npm start
```

(In Windows PowerShell, `npm.cmd` instead of `npm`.) Open `http://localhost:8788/` on the host PC. The host and results pages open only on that PC; phones on the same router open the judges' page from the QR code.

Without enough phones, `node apps/server/sim-judges.mjs <session> <count>` stands in for judges (the session is the four-digit number in the QR address).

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
