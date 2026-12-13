# R4111 - Reliability dashboard (candidate)

Base: R4110-Fix2 checkpoint 0c5d821. No database changes, no automatic work orders, and no new operational records. Existing admin-only evidence endpoints remain unchanged.

- MTTR: verified unique reviewed repair events with positive active repair duration; monthly and factory breakdown; weighted sums, not means of means. A native verified terminal status is accepted. Missing duration remains missing.
- MTBF sample: existing B3P1 production run evidence only, five complete non-estimated same-day measures. Net hours divided by unique verified failures only when daily counts reconcile and inputs are valid. Reported failure-stop gap is separate. This is daily count reconciliation, NOT individually linked incidents or proof of coverage. Official MTBF stays unavailable; zero failures never returns infinity. Other factories need runtime and incident coverage. Availability is sample only.
- No inference from metres, historical totals, BD count or stop duration. Out-of-run events and rejected inputs are disclosed. Existing R4107 review workflow remains in place.

Verification: 19 synthetic checks executed against the pure calculation in a JavaScript runtime before commit; a Node test is provided. Full npm test, authenticated UI test and Windows live data acceptance have NOT been run for this candidate. Previous 80 test failures are not resolved by this scope. Do not merge main or deploy automatically. To review: node --test test/r4111-reliability.test.js; npm test; compare B3P1 production-day counts with failure evidence; exercise scope and time filters, no-data rendering and R4107 drill-down. Rollback code by reverting R4111 commits (no migration).
