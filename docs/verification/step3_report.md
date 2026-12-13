# Step 3 Verification & Determinism Report — MS Trader Study Desk

**Generated directly by:** `src/utils/step3Report.ts` (`generateStep3ReportMarkdown`, verified byte-for-byte in `src/utils/step3Verification.test.ts`)  
**Fixture:** `fixtures/step2_btc15m_window.json` (`480` closed BTC 15m candles, `2026-12-03T11:45:00.000Z` -> `2026-12-08T11:30:00.000Z`)  
**Fixture SHA-256:** `ba8233d8e1454b594cf1de9a1ca01b85a6ff28c2fce8600c9389e7540ee2d3d9`  
**Pinned Base Settings:** `rtRuleMode='codebook-l03'`, `motherCancelBoundary='open'`, `bInvalidates=false`, `boxInvalidation=true`, `equalBoundaryCounts=false`, `wickMaxMultipleOfBody=2`, `doubleTopTwoWickDetector=false`  
**Parent Only Switch Invariant:** `step2CheckMode` is display-only; engine determinism verified = **PASS**

---

## 1. Frozen BTC 15m Matrix (Production Engine `evaluateTimeframeStructure`)

| Setting Combination | Parent/Local | BOS/MSS/CHoCH | Failed MSS | Sweeps | Double Returns | QML/BRK/Hist | End P1 / P2 / P3 |
|---|---:|---:|---:|---:|---:|---:|---|
| `wickFilter=ON`, `choch=unselected` | `40/25` | `12/7/0` | `1` | `8` | `7` | `2/5/23` | `48,026 / pending / pending` |
| `wickFilter=OFF`, `choch=unselected` | `38/26` | `12/6/0` | `1` | `7` | `6` | `2/6/22` | `47,751 / 47,276 / 48,026` |
| `wickFilter=ON`, `choch=assume-one-close` | `40/25` | `12/7/7` | `1` | `8` | `7` | `2/5/23` | `48,026 / pending / pending` |
| `wickFilter=OFF`, `choch=assume-one-close` | `38/26` | `12/6/6` | `1` | `7` | `6` | `2/6/22` | `47,751 / 47,276 / 48,026` |
| `wickFilter=ON`, `choch=assume-two-close` | `40/25` | `12/7/7` | `1` | `8` | `7` | `2/5/23` | `48,026 / pending / pending` |
| `wickFilter=OFF`, `choch=assume-two-close` | `38/26` | `12/6/6` | `1` | `7` | `6` | `2/6/22` | `47,751 / 47,276 / 48,026` |

### End-State Details (`chochDetector = 'unselected'`)

- **Wick Filter ON:** Parent direction `bullish`, `P1 = 48,026`, `P2/P3 pending`, preceding bearish `P3 = 47,365`. Latest event: `MSS` (`MSS+`) at protected raw P2 `47,806` (`2026-12-08T09:30:00.000Z`, confirmed `2026-12-08T09:45:00.000Z`; Dec 8 09:15Z close `47,946` & 09:30Z close `47,826` > protected `47,806`).
- **Wick Filter OFF:** Parent direction `bullish`, `P1 = 47,751`, `P2 = 47,276`, `P3 = 48,026`. Latest event: `SWEEP` (`Sweep < P2`) at `47,276` (`2026-12-08T10:45:00.000Z`).
- **CHoCH Detectors:** `assume-one-close` produces `7` CHoCH (ON) and `6` CHoCH (OFF); `assume-two-close` produces `7` CHoCH (ON) and `6` CHoCH (OFF), leaving parent `MSS` counts invariant.

---

## 2. Exact First Divergence Analysis

1. **First ON vs OFF Engine Divergence (`parent bullish P2`):**
   - **Rule & Confirmation:** `L03-R04`, confirmed at `2026-12-03T14:15:00.000Z`.
   - **Wick Filter ON Selection:** `50,939` from `2026-12-03T12:15:00.000Z` (`O 51,278 H 52,573 L 50,939 C 51,843`).
   - **Wick Filter OFF Selection:** Raw extreme `50,823` from `2026-12-03T12:45:00.000Z` (`O 51,613 H 51,614 L 50,823 C 51,411`).
   - **Cause:** L17 (wick > 2x body) excludes 12:45Z raw wick 50,823 from marked extreme under ON, selecting 12:15Z low 50,939 instead. (body 202, lower wick 588 > 2x body -> marked low 51411).
2. **Dec 8 Protected P2 Cascade (`2026-12-08T02:30:00.000Z`):**
   - **Candle:** `O 47,170 H 47,472 L 47,057 C 47,075` (body 95, upper wick 302 > 2x body -> marked high 47170 under ON vs raw high 47472 under OFF).
   - **Raw Threshold vs Filtered Mark:** Bearish protected P2 is raw `47,286` under ON vs raw `47,472` under OFF. ON triggers its final `MSS+` at `2026-12-08T09:30:00.000Z` (confirmed `2026-12-08T09:45:00.000Z`) on `09:15Z`/`09:30Z` closes above `47,806`, whereas OFF triggers `MSS+` at `2026-12-08T06:00:00.000Z` (confirmed `2026-12-08T06:15:00.000Z`). Raw close break thresholds remain distinct from L17 filtered display prices.
3. **Divergence vs Historical `docs/verification/step3_report.md`:**
   - Prior docs/verification/step3_report.md listed stale Step 3 totals (ON 40/21, OFF 38/22, QML/BRK 1/4 ON & 1/5 OFF) before Batch 1 fixed `stepLocalAeTracker` so an opposite-colored candle setting a new extreme (`2026-12-04T15:30Z` green `L 50,718 < 15:15Z L 50,782`, matching Zeela `10 Dec 16:00`) opens an RT-2 mother candle instead of being dropped (+4 local points C/D/2/1 and +1 active QML/BRK pair).
