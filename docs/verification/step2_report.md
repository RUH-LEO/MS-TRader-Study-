# Step 2 Verification Report (Native Parent Marking on BTC 15m)

## Pinned Settings
- **Default Live / BTC 15m Check Mode:** `wickFilterEnabled=ON (2x body)`, `bInvalidates=OFF`, `boxInvalidation=ON`, `equalBoundaryCounts=OFF`, `rtRuleMode=codebook-l03`, `motherCancelBoundary=open`, `step2CheckMode=ON`
- **Synthetic Fixture A (primary acceptance):** `wickFilterEnabled=OFF`, `atrPresets=OFF`, `bigCandleException=ON (no Step 2 box uses c12-c15)`, `hiddenStructure=OFF`, `bInvalidates=OFF`, `boxInvalidation=ON`, `equalBoundaryCounts=OFF`
- **Step 1 Baseline Check:** **`baseline missing`** (asset audit unverified; `public/assets` and `src/data/courseSeed.ts` left untouched).

---

## Section 5 Acceptance PASS/FAIL Table (Fixture A & Tail & T2-16)
| Check | Expected | Actual | Result |
| --- | --- | --- | --- |
| P1 (c5) | 110 @ c5 (09:15, 1793610900000), confirm c7 close 10:00 (1793613600000) via RT-1 | 110 @ c5, confirm 1793613600000 via L03-R03 | **PASS** |
| Pre-formation Boxes (c12) | 0 QML / 0 Breaker revealed before c13 close | 0 boxes at c0..c12 | **PASS** |
| 1-2 Formation + P2 (c13) | Body close 111 > 110 at c13 close (1793619000000); P2=100 (c10, 1793615400000) | P2=100 @ c10, confirm 1793619000000 | **PASS** |
| QML & Breaker Revealed (c13) | QML 108–110 (start c5), Breaker 100–101.5 (start c10), active | QML 108–110, BRK 100–101.5 @ c13 close | **PASS** |
| P3 Developing | 112 (c13), 118 (c14), 125 (c15), 125 (c16) | 112, 118, 125, 125 | **PASS** |
| P3 Confirmed (c17) | 125 (c15, 1793619900000) confirmed c17 close 12:30 (1793622600000) by RT-3 | 125 @ c15, confirm 1793622600000 via L03-R06 | **PASS** |
| Active Boxes at c19 | QML 108–110 & BRK 100–101.5 active, extended to c19 | active, 108–110 & 100–101.5 | **PASS** |
| Marking Status Counts (c19) | P1=1, P2=1, P3 confirmed=1, developing=0, QML=1, breaker=1 | P1=1, P2=1, P3=1, P3?=0, QML=1, BRK=1 | **PASS** |
| Tail c20–c24 | c20 QML tested; c21 QML tested; c22 QML historical (stop c22); c23 BRK tested; c24 BRK historical (stop c24) | Exact match across all 5 tail bars | **PASS** |
| Mutations M1, M1b, M2, M3 | Exact delay at c14 (M1/M1b), P3?=131 (M2), mirror P1'=110/P2'=120/P3'=95 (M3) | All 4 mutations PASS | **PASS** |
| T2-16 Wick Filter ON (Fixture A) | P1=109 (c6), QML=106–109, P2=100 (c10), BRK=100–101.5, P3=125 (c17) | Exact match + boundary 2x/body=0 PASS | **PASS** |

---

## Fixture A Candle-by-Candle Replay Log (c0–c24)
| Bar | UTC Open & OHLC | P1 | P2 | P3? | P3 | QML | Breaker |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| c0 | 08:00 (100/102/99/101) | — | — | — | — | — | — |
| c1 | 08:15 (101/103/100/102.5) | — | — | — | — | — | — |
| c2 | 08:30 (102.5/105/102/104.5) | — | — | — | — | — | — |
| c3 | 08:45 (104.5/107/104/106.5) | — | — | — | — | — | — |
| c4 | 09:00 (106.5/108/106/107.5) | — | — | — | — | — | — |
| c5 | 09:15 (107.5/110/105/108) | — | — | — | — | — | — |
| c6 | 09:30 (108/109/105.5/106) | — | — | — | — | — | — |
| c7 | 09:45 (106/107/103/104) | 110 | — | — | — | — | — |
| c8 | 10:00 (104/105/101/102) | 110 | — | — | — | — | — |
| c9 | 10:15 (102/103/100.5/101) | 110 | — | — | — | — | — |
| c10 | 10:30 (101.5/102/100/100.5) | 110 | — | — | — | — | — |
| c11 | 10:45 (100.8/103/100.6/102.5) | 110 | — | — | — | — | — |
| c12 | 11:00 (102.5/106/102/105.5) | 110 | — | — | — | — | — |
| c13 | 11:15 (105.5/112/105/111) | 110 | 100 | 112 | — | 108-110 (active) | 100-101.5 (active) |
| c14 | 11:30 (111/118/110.5/117) | 110 | 100 | 118 | — | 108-110 (active) | 100-101.5 (active) |
| c15 | 11:45 (117/125/116.5/123) | 110 | 100 | 125 | — | 108-110 (active) | 100-101.5 (active) |
| c16 | 12:00 (123/124.5/121.5/124) | 110 | 100 | 125 | — | 108-110 (active) | 100-101.5 (active) |
| c17 | 12:15 (124/124.5/119/120) | 110 | 100 | — | 125 | 108-110 (active) | 100-101.5 (active) |
| c18 | 12:30 (120/121/117/118) | 110 | 100 | — | 125 | 108-110 (active) | 100-101.5 (active) |
| c19 | 12:45 (118/119/116/117.5) | 110 | 100 | — | 125 | 108-110 (active) | 100-101.5 (active) |
| c20 | 13:00 (117.5/118/109.5/110.5) | 110 | 100 | — | 125 | 108-110 (tested) | 100-101.5 (active) |
| c21 | 13:15 (110.5/111/107.5/109) | 110 | 100 | — | 125 | 108-110 (tested) | 100-101.5 (active) |
| c22 | 13:30 (109/109.5/106.5/107.5) | 110 | 100 | — | 125 | 108-110 (historical) | 100-101.5 (active) |
| c23 | 13:45 (107.5/108/99/101) | 110 | 100 | — | 125 | 108-110 (historical) | 100-101.5 (tested) |
| c24 | 14:00 (101/101.5/98.5/99.5) | 110 | 100 | — | 125 | 108-110 (historical) | 100-101.5 (historical) |

---

## Section 7: Frozen BTC 15m Window Results
- **File:** `fixtures/step2_btc15m_window.json` (`480` closed candles, `2026-12-03T11:45:00.000Z` to `2026-12-08T11:30:00.000Z`)
- **Verified SHA-256:** `ba8233d8e1454b594cf1de9a1ca01b85a6ff28c2fce8600c9389e7540ee2d3d9` (matches `fixtures/step2_btc15m_window.meta.json`)

### First Complete Parent 1-2-3 + QML + Breaker (`wickFilter = ON`, default)
- **Direction:** BULLISH (sequenceId=1)
- **P1:** Price **52975** | Rule: L03-R03
  - Source candle: 2026-12-03T11:45:00.000Z (1796298300000) · O=52906, H=52975, L=52414, C=52482
  - Confirmation candle (close boundary 2026-12-03T13:00:00.000Z): 2026-12-03T12:45:00.000Z (1796301900000) · O=51613, H=51614, L=50823, C=51411
- **P2:** Price **50939** | Rule: L03-R04
  - Source candle: 2026-12-03T12:15:00.000Z (1796300100000) · O=51278, H=52573, L=50939, C=51843
  - 1-2 Formation confirmation candle (close boundary 2026-12-03T14:15:00.000Z): 2026-12-03T14:00:00.000Z (1796306400000) · O=52499, H=53570, L=52450, C=53175
- **P3:** Price **55055** | Rule: L03-R06
  - Source candle: 2026-12-03T16:00:00.000Z (1796313600000) · O=54681, H=55055, L=54285, C=54350
  - Confirmation candle (close boundary 2026-12-03T17:00:00.000Z): 2026-12-03T16:45:00.000Z (1796316300000) · O=54405, H=54415, L=54005, C=54054
- **QML Box:** Bottom **52482** – Top **52975** | Status: **historical** | Start: 2026-12-03T11:45:00.000Z | Reveal: 2026-12-03T14:15:00.000Z
- **Breaker Box:** Bottom **50939** – Top **51278** | Status: **historical** | Start: 2026-12-03T12:15:00.000Z | Reveal: 2026-12-03T14:15:00.000Z

### Comparison: Frozen BTC 15m `wickFilter = ON` vs `wickFilter = OFF`
- Parent points count: ON = 35, OFF = 34
- Parent boxes count: ON = 24, OFF = 24
- Index 1: Filter ON = P2@50939 (2026-12-03T12:15:00.000Z) | Filter OFF = P2@50823 (2026-12-03T12:45:00.000Z)
- Index 16: Filter ON = P2@45563 (2026-12-06T22:30:00.000Z) | Filter OFF = P2@45552 (2026-12-06T22:45:00.000Z)
- Index 17: Filter ON = P3@47822 (2026-12-07T05:30:00.000Z) | Filter OFF = P3@47974 (2026-12-07T05:15:00.000Z)
- Index 18: Filter ON = P2@47535 (2026-12-07T05:45:00.000Z) | Filter OFF = P2@47527 (2026-12-07T05:30:00.000Z)
- Index 22: Filter ON = P1@47500 (2026-12-07T10:30:00.000Z) | Filter OFF = P1@47386 (2026-12-07T11:00:00.000Z)
- Index 28: Filter ON = P3@46802 (2026-12-08T00:45:00.000Z) | Filter OFF = P3@46727 (2026-12-08T01:00:00.000Z)
- Index 29: Filter ON = P2@47286 (2026-12-08T02:00:00.000Z) | Filter OFF = P2@47472 (2026-12-08T02:30:00.000Z)
- Index 31: Filter ON = P1@47137 (2026-12-08T04:45:00.000Z) | Filter OFF = P1@47751 (2026-12-08T05:45:00.000Z)
- Index 32: Filter ON = P1@47751 (2026-12-08T05:45:00.000Z) | Filter OFF = P2@47276 (2026-12-08T07:15:00.000Z)
- Index 33: Filter ON = P2@47365 (2026-12-08T08:30:00.000Z) | Filter OFF = P3@48026 (2026-12-08T09:15:00.000Z)
- Index 34: Filter ON = P3@48026 (2026-12-08T09:15:00.000Z) | Filter OFF = none
- Box 1: Filter ON = BRK 50939-51278 (historical) | Filter OFF = BRK 50823-51613 (historical)
- Box 11: Filter ON = BRK 45563-46139 (historical) | Filter OFF = BRK 45552-45897 (historical)
- Box 12: Filter ON = QML 47571-47822 (historical) | Filter OFF = QML 47725-47974 (historical)
- Box 13: Filter ON = BRK 47535-47571 (historical) | Filter OFF = BRK 47527-47717 (historical)
- Box 16: Filter ON = QML 47500-47594 (historical) | Filter OFF = QML 47386-47644 (historical)
- Box 20: Filter ON = QML 46802-46945 (historical) | Filter OFF = QML 46727-46949 (historical)
- Box 21: Filter ON = BRK 46860-47286 (historical) | Filter OFF = BRK 47170-47472 (historical)
- Box 23: Filter ON = BRK 47365-47396 (historical) | Filter OFF = BRK 47276-47465 (tested)

---

## Screenshots Delivered (`Step 2 check mode ON`)
- `docs/verification/step2_fixtureA_c16.png`
- `docs/verification/step2_fixtureA_c19.png`
- `docs/verification/step2_fixtureA_tail_c24.png`
- `docs/verification/step2_btc15m_frozen.png`

---

## Test Commands & Output Summary
```text
$ npx tsx --test src/utils/step2Verification.test.ts
TAP version 13
# Subtest: T2-01 RT-1: wick-only fails, close passes, mirror (220 - price)
ok 1 - T2-01 RT-1: wick-only fails, close passes, mirror (220 - price)
  ---
  duration_ms: 5.958732
  type: 'test'
  ...
# Subtest: T2-02 RT-3: engulfing wick-only fails, close passes, mirror (220 - price)
ok 2 - T2-02 RT-3: engulfing wick-only fails, close passes, mirror (220 - price)
  ---
  duration_ms: 0.696909
  type: 'test'
  ...
# Subtest: T2-03 Mother candle L03-R05: Om=110, T=111, F=106 across cases a..f and mirror
ok 3 - T2-03 Mother candle L03-R05: Om=110, T=111, F=106 across cases a..f and mirror
  ---
  duration_ms: 0.926605
  type: 'test'
  ...
# Subtest: T2-04 Mother candle unresolved L03 precedence cases a..f and mirror
ok 4 - T2-04 Mother candle unresolved L03 precedence cases a..f and mirror
  ---
  duration_ms: 0.520396
  type: 'test'
  ...
# Subtest: T2-05..T2-08, T2-09a, T2-11 Fixture A replay c0..c19 exact marks, boxes, immutability, counts
ok 5 - T2-05..T2-08, T2-09a, T2-11 Fixture A replay c0..c19 exact marks, boxes, immutability, counts
  ---
  duration_ms: 6.250993
  type: 'test'
  ...
# Subtest: T2-09b Lifecycle tail (c20..c24): tested -> historical & right edge stops cleanly
ok 6 - T2-09b Lifecycle tail (c20..c24): tested -> historical & right edge stops cleanly
  ---
  duration_ms: 1.738632
  type: 'test'
  ...
# Subtest: T2-10 Mutations M1, M1b, M2, M3 on Fixture A
ok 7 - T2-10 Mutations M1, M1b, M2, M3 on Fixture A
  ---
  duration_ms: 1.799027
  type: 'test'
  ...
# Subtest: T2-12 Forming candle confirms nothing and emits no new boxes/points
ok 8 - T2-12 Forming candle confirms nothing and emits no new boxes/points
  ---
  duration_ms: 0.322079
  type: 'test'
  ...
# Subtest: T2-16 Wick filter ON on Fixture A + boundary checks (exact 2x and body=0)
ok 9 - T2-16 Wick filter ON on Fixture A + boundary checks (exact 2x and body=0)
  ---
  duration_ms: 0.859655
  type: 'test'
  ...
# Subtest: T2-13 Safety grep & T2-14 read-only assets/courseSeed presence check
ok 10 - T2-13 Safety grep & T2-14 read-only assets/courseSeed presence check
  ---
  duration_ms: 16.201701
  type: 'test'
  ...
# Subtest: T2-17 Check mode hides non-parent layers & Why-this-mark fields populated for all 5 objects
ok 11 - T2-17 Check mode hides non-parent layers & Why-this-mark fields populated for all 5 objects
  ---
  duration_ms: 1.564359
  type: 'test'
  ...
# Subtest: Frozen BTC 15m window: SHA-256 integrity, determinism, and zero-repaint replay
ok 12 - Frozen BTC 15m window: SHA-256 integrity, determinism, and zero-repaint replay
  ---
  duration_ms: 106.089028
  type: 'test'
  ...
1..12
# tests 12
# suites 0
# pass 12
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 735.812502

$ npx tsx --test src/utils/structureEngine.test.ts
TAP version 13
# Subtest: computeStructureBoxBounds follows exact QML (P1) and Breaker (P2) table
ok 1 - computeStructureBoxBounds follows exact QML (P1) and Breaker (P2) table
  ---
  duration_ms: 2.665513
  type: 'test'
  ...
# Subtest: forming candle and wick-only probes never confirm Parent 1-2-3 (L03-R04)
ok 2 - forming candle and wick-only probes never confirm Parent 1-2-3 (L03-R04)
  ---
  duration_ms: 3.166898
  type: 'test'
  ...
# Subtest: Parent 1-2-3 confirmation, QML/BRK bounds, L03-R08 times, and BOS 3.1 roll on old P3 wick
ok 3 - Parent 1-2-3 confirmation, QML/BRK bounds, L03-R08 times, and BOS 3.1 roll on old P3 wick
  ---
  duration_ms: 2.809059
  type: 'test'
  ...
# Subtest: OQ-01 Mother Candle cancel vs qualify boundary setting
ok 4 - OQ-01 Mother Candle cancel vs qualify boundary setting
  ---
  duration_ms: 0.755418
  type: 'test'
  ...
# Subtest: SWEEP vs FAILED_MSS (1 close) vs MSS (2 consecutive closes past protected P2)
ok 5 - SWEEP vs FAILED_MSS (1 close) vs MSS (2 consecutive closes past protected P2)
  ---
  duration_ms: 0.879909
  type: 'test'
  ...
# Subtest: Local A-E tracking & C->1 / D->2 handoff promotes local boxes and emits M5 study signal
ok 6 - Local A-E tracking & C->1 / D->2 handoff promotes local boxes and emits M5 study signal
  ---
  duration_ms: 4.126887
  type: 'test'
  ...
# Subtest: Model 6 is strictly Context-Only and zero-lookahead Replay hides future bars
ok 7 - Model 6 is strictly Context-Only and zero-lookahead Replay hides future bars
  ---
  duration_ms: 1.019674
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 259.568107
```

---

## Section 9: Logged Only (Do Not Fix Now — Out of Step 2 Scope)
1. 30m M3 LONG plan (`entry 45,995.00 / SL 46,285.07 / TP1 46,575.14`) displaying invalid `2:1` R:R.
2. Model 6 text `"Cancel HTF bias on 1 H4 close"` (when full multi-layer view is enabled).
3. Header `"223 rules (0 approved)"` beside signals (hidden under Step 2 Check Mode, remains present when Check Mode is OFF).
4. Overlapping non-parent badges in multi-layer mode.
5. 4h cross-TF boxes running to the right edge when historical.
6. 1d forming-candle MSS evidence edge case.
7. Pre-existing unrelated test failure in `src/utils/exchangeLogic.test.ts` (missing `public/assets/aistudio/cm-1795907026906.chart-moment.v1_0781d2af.json`).
