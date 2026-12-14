# R4111 - Reliability dashboard (development candidate)

Base: snapshot/r4110-fix2 checkpoint 0c5d821. Development branch development/r4111-kpi. No live database changes, no automatic work orders, and no new operational records were created in development.

## Measurement rules
- MTTR: verified unique reviewed repair events with positive active repair duration; monthly and factory breakdown; weighted sums, not means of means. Native verified terminal status accepted. Missing duration remains missing.
- B3P1 legacy daily production sample: five complete non-estimated same-day measures. Net hours divided by unique verified failures only when daily counts reconcile and inputs are valid. Reported failure-stop gap is separate. Daily reconciliation is NOT individually linked incidents or proof of coverage. Availability is sample only.
- R4111 coverage workflow: manager explicitly attests actual net runtime and all failures for a root equipment and a half-open timestamp interval [start,end), cites evidence and supplies expected failure count. Server requires admin plus equipment.view and work_order.view and work_order.correct for changes. Validates runtime bounds and count, rejects overlap, unverified events and mismatched counts. Stores event IDs and versions; report rechecks them live and excludes stale periods. Correction uses audited void and new attestation rather than deletion. Only complete recorded periods within the selected month filter enter the pooled documented MTBF; no prorating or extrapolation. Equipment count indicates coverage presence, not full time coverage. Full-factory or organizational MTBF must not be claimed without complete eligible fleet and interval coverage. Zero failures yields unavailable ratio rather than infinity.
- No inference from metres, historical totals, BD count or stop duration. Rejected inputs and excluded/outside periods disclosed. Existing R4107 review workflow stays intact.

## Files
- public/insights/control-r4102.js: dashboard, evidence calculations, period registration and void UI.
- server/reliability-r4111.js and server/maintenance-routes.js: evidence validation, authorized API and audit trail.
- migrations/025_r4111_reliability_coverage.sql: proposed new table and index, no seed. Apply only after testing on an isolated database and resolving earlier migration gaps, including 024_supplier_registry.sql.
- test/r4111-reliability.test.js and test/r4111-coverage.test.js: focused synthetic tests.

## Acceptance and rollback
Run node --test test/r4111-reliability.test.js test/r4111-coverage.test.js; npm test. In a disposable PostgreSQL instance restore the existing schema, run migration 025, exercise authorized and forbidden requests, overlap/concurrent writes, stale event snapshot, void audit, zero-failure periods, and fresh authenticated browser session with both APIs. Confirm actual period counts and UI filters (hard refresh). Previous full-suite failures and earlier missing migrations are not fixed by this scope. Do not merge main or deploy automatically. No live tests or migration execution were performed. Backup database and code before deployment. Rollback by reverting code; retain any audited periods created after deployment, never drop evidence blindly.

## R4111.1 managerial evidence controls
- MTTR server and dashboard apply the same terminal status, review revision and duration checks; newly confirmed events record the native event row version. Legacy snapshots without that version remain eligible under the prior exact timestamp/order checks. Duplicate confirmations are excluded, not silently deduplicated.
- Review progress shows all-time eligible work orders separately from time-filtered KPI; pending, stale and confirmed missing-duration cases require follow-up. No bulk approval.
- Documented MTBF appears on the main KPI row. Monthly bars use only periods wholly inside one month; cross-month periods remain in overall totals without fabricated allocations. Equipment coverage is presence of at least one valid period, not proof of full time coverage. Invalid overlap and runtime bounds fail closed.
- 35 synthetic assertions passed in JS runtime for these changes. Full Node, PostgreSQL and browser acceptance remain pending.

- R4111.2: an existing confirmed/linked failure can receive a new attested repair-duration review revision. Requires current order/review/event versions, terminal verified event and no other confirmed review; original event is unchanged, and audit and review commit together. The failure-review screen uses the dashboard sample calculation. 20 synthetic checks on mocked DB transactions passed; real PostgreSQL and browser tests pending.

## Read-only migration readiness
With DATABASE_URL explicitly set in an authorized environment, run `node scripts/check-r4111-readiness.js`. It reads only information_schema and the migration ledger; never runs a migration or writes audit/data. It reports missing prerequisites, missing 024, pending 025, incomplete/untracked tables and checksum conflicts. Column presence is not full constraint validation. Exit 2 means review required. Full migration approval is always false until isolated restore/testing; do not run the generic migration runner against the live database on this evidence alone. 13 synthetic assertions passed for readiness. Cache tags for the two UI files are R4111.2.

## R4111.3 chart QA
Shared chart renderer with common numeric baseline, accessible labels, explicit null/zero separation, no dummy bars for missing values, numeric axis, monthly MTTR bars, monthly MTBF bars, work-order volume/type and BD-duration charts. Full-width responsive chart sections and horizontal scroll to latest month; switching failure metric updates only chart (no loss of form state). 15 synthetic assertions passed in JS runtime. Browser preview uses synthetic fixtures; real authenticated browser and live DB acceptance still pending.

- Chart-only browser acceptance: Chromium rendered a standalone preview containing the exact chartModel/chartHTML functions and added chart CSS (fingerprints matched the repository). Desktop 1400px and mobile 390px, missing versus zero markers, 72-month horizontal scroll, count/hour selection and light/dark preview checked; no page script errors. This is not authenticated application UI or live database acceptance.

## R4111.4 management reporting
Pareto ranks verified unique failure events by equipment and includes unassigned events; remaining groups are aggregated without losing the denominator. Downtime Pareto requires all selected event durations to be known, and zero total has no percentage. Comparison is organization view only; per-factory ratios and missing data remain explicit. Print report includes selected range, source time, separate PM/BD periods, tables, caveats and signature fields. Print suppresses scrollable charts in favor of complete numeric tables. 26 synthetic assertions passed in JS runtime; authenticated app/browser and live database still pending. No new migration or operational record.
