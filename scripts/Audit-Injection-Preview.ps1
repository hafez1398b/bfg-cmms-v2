#Requires -Version 5.1
<#
.SYNOPSIS
    Read-only live audit of injection machines B1P01 / B1P02 on Preview (port 8082).

.DESCRIPTION
    This is the FIRST step for any injection-structure work (see
    docs/INJECTION-STRUCTURE-CORRECTION-FA.md). It changes nothing:

      0. Refuses to run unless you explicitly confirm (-ConfirmPreview) that
         DATABASE_URL points ONLY at the Preview database. Production (8080)
         is never a target of this script.
      1. Checks the Preview app health endpoint (default http://127.0.0.1:8082).
      2. Runs node scripts/audit-injection-live.js — SELECT-only queries in a
         READ ONLY transaction — and writes the JSON report to backups\.
      3. Runs the existing read-only structure diagnosis for each machine.

    Review the JSON report (structure counts, spare relations vs warehouse
    items, PM plans, instruments) and resolve the NEEDS_CONFIRMATION items
    with a human before considering any -Apply step. The older
    Correct-Injection-Structure.ps1 now also refuses to build a parallel
    tree over B1P01, whose live structure already exists.

.PARAMETER BaseUrl
    Preview app base URL. Default: http://127.0.0.1:8082

.PARAMETER Codes
    Equipment codes to audit. Default: B1P01, B1P02.

.PARAMETER ConfirmPreview
    Mandatory safety switch: confirms DATABASE_URL targets ONLY the Preview
    database. The script will not run without it.

.PARAMETER OutFile
    JSON report path. Default: backups\injection-live-audit-<timestamp>.json

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\Audit-Injection-Preview.ps1 -ConfirmPreview

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\Audit-Injection-Preview.ps1 -ConfirmPreview -Codes B1P01
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://127.0.0.1:8082',
    [string[]]$Codes = @('B1P01', 'B1P02'),
    [switch]$ConfirmPreview,
    [string]$OutFile
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new() } catch { }

if (-not $ConfirmPreview) {
    throw 'Refusing to run: pass -ConfirmPreview to confirm DATABASE_URL points ONLY at the Preview (8082) database. Production (8080) must never be targeted by this audit.'
}

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'package.json'))) {
    throw "Repository root not found next to this script (expected package.json in '$repoRoot')."
}

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string[]]$ArgumentList,
        [Parameter(Mandatory = $true)][string]$StepName
    )
    Write-Host "`n=== $StepName ===" -ForegroundColor Cyan
    Write-Host "$FilePath $($ArgumentList -join ' ')"
    & $FilePath @ArgumentList
    if ($LASTEXITCODE -ne 0) {
        throw "$StepName failed with exit code $LASTEXITCODE. Nothing further was run; check the output above."
    }
}

# --- Preflight (no secret is ever printed) ---------------------------------
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js was not found in PATH. Install Node >= 18.11 on this host, then re-run.'
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules\pg'))) {
    throw 'node_modules\pg is missing. Run `npm ci` in the repository root first, then re-run.'
}
$envFile = Join-Path $repoRoot '.env'
$hasDatabaseUrl = [bool]$env:DATABASE_URL
if (-not $hasDatabaseUrl -and (Test-Path -LiteralPath $envFile)) {
    $hasDatabaseUrl = [bool](Select-String -LiteralPath $envFile -Pattern '^\s*DATABASE_URL\s*=\s*\S+' -Quiet)
}
if (-not $hasDatabaseUrl) {
    throw 'DATABASE_URL is not configured (neither $env:DATABASE_URL nor a .env entry). No audit was run.'
}

# --- Preview health gate: the app on 8082 must be up and database-ready ----
try {
    $health = Invoke-RestMethod -Uri "$BaseUrl/api/health" -TimeoutSec 10
} catch {
    throw "Preview health check failed for $BaseUrl/api/health : $($_.Exception.Message). Is the Preview app running on 8082? No audit was run."
}
if ($health.status -ne 'ready' -or $health.database -ne $true) {
    throw "Preview health is not ready (status=$($health.status), database=$($health.database)). No audit was run."
}
Write-Host "Preview health OK: $BaseUrl (status=$($health.status), database=$($health.database))" -ForegroundColor Green

if ([string]::IsNullOrWhiteSpace($OutFile)) {
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $OutFile = Join-Path $repoRoot "backups\injection-live-audit-$stamp.json"
}

Push-Location $repoRoot
try {
    $codeList = ($Codes | ForEach-Object { $_.Trim().ToUpperInvariant() } | Where-Object { $_ }) -join ','
    if ([string]::IsNullOrWhiteSpace($codeList)) { throw 'At least one equipment code is required (-Codes).' }

    Invoke-Checked -FilePath 'node' `
        -ArgumentList @('scripts/audit-injection-live.js', '--codes', $codeList, '--out', $OutFile) `
        -StepName 'READ-ONLY live audit (SELECT only, READ ONLY transaction)'

    foreach ($code in ($codeList -split ',')) {
        Invoke-Checked -FilePath 'node' `
            -ArgumentList @('scripts/diagnose-equipment-structure.js', $code) `
            -StepName "Structure diagnosis (read-only): $code"
    }

    if (Test-Path -LiteralPath $OutFile) {
        $report = Get-Content -LiteralPath $OutFile -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($code in ($codeList -split ',')) {
            $target = $report.targets.$code
            if ($target -and $target.root) {
                Write-Host ("{0}: id={1} rowVersion={2} structure={3} (active {4}) spares={5} pmPlans={6} instruments={7}" -f `
                    $code, $target.root.id, $target.root.rowVersion, $target.structure.total, `
                    $target.structure.active, $target.spares.relations, $target.pmPlans.total, $target.instruments.total)
            } else {
                Write-Host "${code}: NO ROOT ROW FOUND (see report)" -ForegroundColor Yellow
            }
        }
    }

    Write-Host "`nPASS (audit only, no database changes): report written to $OutFile" -ForegroundColor Green
    Write-Host 'Next step: review the report and resolve NEEDS_CONFIRMATION items with a human before any Preview apply.'
}
finally {
    Pop-Location
}
