# PR #12 — Isolated Windows PostgreSQL acceptance

## Scope and status

This branch is based on the exact PR #12 head `377963f2c1800ea92c1c8e9b8a7a81e40a94e45d`. It adds resource-level equipment Scope validation to recommendation review and a PostgreSQL regression case. It does not merge or deploy anything, and does not change application migrations or schema. The parent PR includes Migration 021 and equipment dossier changes, despite the original PR description; confirm that broader scope separately.

## Run on a Windows staging workstation

Use Git and Docker Desktop (Linux containers). From a dedicated clean checkout of this branch, obtain the approved full HEAD SHA from the draft PR and execute:

```powershell
git rev-parse HEAD
.\scripts\staging\Run-PR12-Staging.ps1 -ExpectedSha '<approved-full-40-character-SHA>' -ReportDirectory 'E:\BFG-Snapshots\PR12-Staging'
```

The runner archives only tracked source at the approved SHA, builds a uniquely tagged test image, installs locked dependencies, runs npm audit, and starts a fresh local PostgreSQL cluster inside a container with network disabled and no host volumes or published ports. It initializes the schema, reapplies Migration 021 to check idempotency, and runs npm test with STRUCTURE_TEST_SOCKET enabled. The original integration suite creates and drops its own random temporary database, and includes the new review-scope regression. Never set the socket to an operational PostgreSQL service.

Expected acceptance markers (only after successful smoke and full tests):

- POSTGRES_INTEGRATION=PASS
- FULL_TEST_SUITE=PASS
- WINDOWS_STAGING_POSTGRES=PASS
- TAP: 0 failures, 0 skips, 0 cancelled; real integration suite passes.

If Docker cannot build or packages cannot be retrieved, or any test fails or is skipped, retain the log and keep the PR Draft. The runner is not an application deployment script.

## Additional acceptance before Merge

- Verify Migration 021 upgrade on a separate, sanitized disposable copy of the pre-upgrade schema (the runner's fresh-schema/idempotency test does not establish upgrade compatibility).
- Verify auth/CSRF through the real application, role and factory permissions, the current factory selection, shared warehouse behavior, and read-only Chat with Data counts against PostgreSQL.
- Confirm that no unauthorized recommendation or dossier details leak (including conflicts), and no denied write or Audit event persists.
- Restore/restart on an isolated staging copy, then obtain approval from the project manager. Do not mark ready or merge without evidence tied to the exact final commit.

## Current evidence

The changed JS files passed syntax checks, the isolated shell runner passed bash syntax checking, and seven direct review-handler scenarios passed with a mock pool. Real PostgreSQL, Docker build, npm audit and PowerShell execution have not yet been rerun on the candidate. A mock route check is not a substitute for the real integration suite.
