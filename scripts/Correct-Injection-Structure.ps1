#Requires -Version 5.1
<#
.SYNOPSIS
    Complete the internal structure of foam injection machines 1 and 2
    (B1P01 / B1P02) from the key parts already recorded on each equipment row.

.DESCRIPTION
    PowerShell entry point for scripts/correct-injection-structure.js.
    It runs, in order:
      1. Read-only diagnosis of each machine BEFORE the correction
         (node scripts/diagnose-equipment-structure.js <code>)
      2. The correction itself (dry-run unless -Apply is given). With -Apply
         a verified, fresh, LOCAL backup file is mandatory - the Node script
         enforces the same gate as `npm run update:apply`, in one transaction,
         idempotently, with an audit_x entry. Nothing is deleted or moved.
      3. Read-only diagnosis AFTER the correction, so the completed
         subsystem / main-component tree can be eyeballed in the output.

    Structure created per machine (canonical kinds, depth derived):
      depth 0  equipment       existing B1P01 / B1P02 row (untouched, ext.keyParts preserved)
      depth 1  subsystem       سیستم هیدرولیک / سیستم دوزینگ و تزریق / سیستم پنوماتیک / سیستم برق و کنترل
      depth 2  main-component  one row per recorded key part, codes like B1P01-HYD-01

.PARAMETER Codes
    Equipment codes to correct. Default: B1P01 (دستگاه تزریق ۱), B1P02 (دستگاه تزریق ۲).

.PARAMETER Apply
    Actually write to PostgreSQL. Without this switch the run is a dry-run:
    the full plan is printed and no row is changed.

.PARAMETER BackupPath
    Local backup file (not a URL), mandatory with -Apply. Create one first with:
        npm run backup:equipment
    or use the standard pg_dump backup used by `npm run update:apply`.
    The file must be fresh (same freshness rule as the update runner).

.EXAMPLE
    # Dry-run first - always do this before applying:
    powershell -ExecutionPolicy Bypass -File .\scripts\Correct-Injection-Structure.ps1

.EXAMPLE
    # Apply with a verified local backup:
    powershell -ExecutionPolicy Bypass -File .\scripts\Correct-Injection-Structure.ps1 -Apply -BackupPath .\backups\pre-injection-structure.dump

.NOTES
    Run from anywhere; the script locates the repository root from its own
    path. DATABASE_URL is read from .env / the environment by the Node
    scripts and is never printed. Re-running with -Apply is safe: existing
    codes are reused, conflicting codes abort the transaction.
#>
[CmdletBinding()]
param(
    [string[]]$Codes = @('B1P01', 'B1P02'),
    [switch]$Apply,
    [string]$BackupPath
)

$ErrorActionPreference = 'Stop'
# Persian equipment / subsystem names must survive the Windows console.
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new() } catch { }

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
    throw 'DATABASE_URL is not configured (neither $env:DATABASE_URL nor a .env entry). No correction was run.'
}
if ($Apply) {
    if ([string]::IsNullOrWhiteSpace($BackupPath)) {
        throw 'With -Apply, -BackupPath <local-backup-file> is required. Create one first (npm run backup:equipment) or reuse the pg_dump backup used for updates.'
    }
    if ($BackupPath -match '^[a-z][a-z0-9+.-]*://') {
        throw '-BackupPath must be a local file path, never a URL.'
    }
    $resolvedBackup = Resolve-Path -LiteralPath $BackupPath -ErrorAction Stop
    if (-not (Test-Path -LiteralPath $resolvedBackup -PathType Leaf) -or (Get-Item -LiteralPath $resolvedBackup).Length -lt 32) {
        throw "-BackupPath '$BackupPath' is not a usable local backup file."
    }
    $BackupPath = $resolvedBackup.Path
}

Push-Location $repoRoot
try {
    $codeList = ($Codes | ForEach-Object { $_.Trim().ToUpperInvariant() } | Where-Object { $_ }) -join ','
    if ([string]::IsNullOrWhiteSpace($codeList)) { throw 'At least one equipment code is required (-Codes).' }

    # 1) BEFORE: read-only diagnosis per machine.
    foreach ($code in ($codeList -split ',')) {
        Invoke-Checked -FilePath 'node' `
            -ArgumentList @('scripts/diagnose-equipment-structure.js', $code) `
            -StepName "BEFORE diagnosis (read-only): $code"
    }

    # 2) Correction: dry-run plan, or apply inside one transaction.
    $nodeArgs = @('scripts/correct-injection-structure.js', '--codes', $codeList)
    if ($Apply) {
        $nodeArgs += @('--apply', '--backup', $BackupPath)
        Invoke-Checked -FilePath 'node' -ArgumentList $nodeArgs `
            -StepName 'APPLY injection structure correction (B1P01/B1P02)'
    } else {
        Invoke-Checked -FilePath 'node' -ArgumentList $nodeArgs `
            -StepName 'DRY-RUN injection structure correction (no writes)'
        Write-Host "`nDry-run only. To apply, re-run with -Apply -BackupPath <local-backup-file>." -ForegroundColor Yellow
    }

    # 3) AFTER: read-only diagnosis per machine to confirm completion.
    foreach ($code in ($codeList -split ',')) {
        Invoke-Checked -FilePath 'node' `
            -ArgumentList @('scripts/diagnose-equipment-structure.js', $code) `
            -StepName "AFTER diagnosis (read-only): $code"
    }

    if ($Apply) {
        Write-Host "`nPASS: injection structure correction applied for $codeList. Verify the AFTER diagnosis above, then open each dossier (تب ساختار) for B1P01 / B1P02." -ForegroundColor Green
    } else {
        Write-Host "`nPASS (dry-run): plan for $codeList printed above; no data was changed." -ForegroundColor Green
    }
}
finally {
    Pop-Location
}
