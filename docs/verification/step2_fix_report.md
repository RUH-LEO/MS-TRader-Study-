# BTC 15m parent markings and chart workspace verification

The browser loaded the same 480 closed BTC candles as the replay tests through a local fixture feed. The first candle opens on December 3, 2026 at 11:45 UTC and the last on December 8 at 11:30 UTC. Fixture SHA-256 `ba8233d8e1454b594cf1de9a1ca01b85a6ff28c2fce8600c9389e7540ee2d3d9`.

| Inspector capture | Source or bounds | Confirmation or lifecycle, UTC |
|---|---|---|
| [P1](step2-inspector-p1.png) | Dec 3 11:45 high 52,975 | 12:45 candle closes at 13:00 |
| [P2](step2-inspector-p2.png) | Dec 3 12:15 low 50,939 | 14:00 candle closes at 14:15. The source candle is green and the inspector flags the course color question. |
| [P3](step2-inspector-p3.png) | Dec 3 16:00 high 55,055 | 16:45 candle closes at 17:00 |
| [QML](step2-inspector-qml.png) | 52,482–52,975 | Revealed at 14:15. The 18:00 candle closes beyond the far edge at 18:15 on Dec 3. |
| [Breaker](step2-inspector-breaker.png) | 50,939–51,278 | Revealed at 14:15. The 07:45 candle closes beyond the far edge at 08:00 on Dec 4. |
| [P2 with wick filter off](step2-inspector-p2-off.png) | Dec 3 12:45 low 50,823 | Same formation close at 14:15 |

The inspector identifies a pivot’s source by its own timestamp. A P2 may also carry P1 in its evidence list. The source row and color check both use the P2 candle.

P1 starts at the fixture boundary. The 11:45 and 12:00 candles already form a two-candle retracement by 12:15. The bootstrap first observes the 12:15 bullish candle, so the first sequence carries a window-start evidence note. On December 4 the later P1 at 51,251 confirms on the 09:45 candle closing at 10:00. The bearish P1 at 47,484 confirms on the 22:00 candle closing at 22:15. Each inspector keeps the later formation event separate.

The December 7 local rising count has D at 47,129 on the 17:30 candle. The 18:15 candle closes at 48,119 above raw C at 48,079. D retains its retracement wick at the local handoff. E stays developing until the opposing retracement confirms. December 8 afternoon annotations fall outside this fixture.

## Checks

- The automated suite exercises replay, rule evidence, the Parent Only renderer, navigation, provisional plan geometry, automatic Fib and manual drawing behavior. Run `npm test`, `npm run lint`, and `npm run build` from the checkout.
- Desktop Chrome exercised time zoom, price zoom/lock/fit, replay preservation, screen and hide modes, saved styles, four panels, linked symbol and replay, pop-out and return. A narrow viewport exercised the mobile panel switcher. Drawing checks covered persistence, anchor editing tools, rollback/redo, clearing unlocked shapes and PNG composition.
- Hosted AI Studio and physical iPhone interaction need a separate check. The original Step 1 asset baseline and original Chart Moment attachment remain unavailable in this checkout. The Chart Moment regression uses its committed synthetic fixture.
