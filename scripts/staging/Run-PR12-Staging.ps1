# Run from a fresh checkout of the candidate. Docker Desktop must use Linux containers.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)]
    [ValidatePattern('^[0-9a-fA-F]{40}$')]
    [string]$ExpectedSha,
    [string]$ReportDirectory = (Join-Path $env:TEMP 'BFG-Staging-Reports')
)
$ErrorActionPreference = 'Stop'
$root = (& git rev-parse --show-toplevel)
if ($LASTEXITCODE -ne 0) { throw 'Not inside a Git checkout.' }
$sha = (& git -C $root rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $sha -ne $ExpectedSha) { throw "Candidate SHA mismatch: $sha" }
$trackedChanges = (& git -C $root status --porcelain --untracked-files=no)
if ($LASTEXITCODE -ne 0 -or $trackedChanges) { throw 'Tracked files are not clean.' }
& git -C $root diff --check "d941bf006cbb21ea1e17a6cb898f0193fef19628...$sha"
if ($LASTEXITCODE -ne 0) { throw 'git diff --check failed.' }
$os = (& docker info --format '{{.OSType}}')
if ($LASTEXITCODE -ne 0 -or $os -ne 'linux') { throw 'Docker Desktop Linux containers required.' }

$stamp = (Get-Date -Format 'yyyyMMdd-HHmmss')
$nonce = [Guid]::NewGuid().ToString('N').Substring(0,8)
$folder = Join-Path $env:TEMP "bfg-pr12-test-$nonce"
$archive = Join-Path $folder 'candidate.zip'
$source = Join-Path $folder 'src'
$tag = "bfg-pr12-test:$($sha.Substring(0,12))-$nonce"
New-Item -ItemType Directory -Force -Path $folder,$source,$ReportDirectory | Out-Null
$report = Join-Path $ReportDirectory "PR12-$($sha.Substring(0,12))-$stamp-$nonce.log"
try {
    "CANDIDATE_SHA=$sha" | Set-Content -Encoding UTF8 $report
    & git -C $root archive --format=zip "--output=$archive" $sha
    if ($LASTEXITCODE -ne 0) { throw 'git archive failed.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $source
    # Build only the committed candidate, never the existing operational directory or secrets.
    & {
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        & docker build --no-cache --file (Join-Path $source 'scripts/staging/Dockerfile.postgres-test') --build-arg "CANDIDATE_SHA=$sha" --tag $tag $source 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $report -Append
        $script:buildExit = $LASTEXITCODE
    }
    if ($buildExit -ne 0) { throw "Test image build failed (exit $buildExit)." }
    # No published ports, volumes, host database connection or provider credentials.
    & {
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        & docker run --rm --network none $tag 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $report -Append
        $script:testExit = $LASTEXITCODE
    }
    if ($testExit -ne 0) { throw "Staging PostgreSQL tests failed (exit $testExit)." }
    if (-not (Select-String -LiteralPath $report -Pattern '^POSTGRES_INTEGRATION=PASS$' -Quiet) -or
        -not (Select-String -LiteralPath $report -Pattern '^FULL_TEST_SUITE=PASS$' -Quiet)) {
        throw 'Missing test acceptance markers.'
    }
    'WINDOWS_STAGING_POSTGRES=PASS' | Tee-Object -FilePath $report -Append
} catch {
    'WINDOWS_STAGING_POSTGRES=FAIL_OR_NOT_RUN' | Tee-Object -FilePath $report -Append
    throw
} finally {
    # Remove only this run's exported sources and its uniquely named test image.
    & {
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        & docker image rm $tag 2>$null | Out-Null
    }
    Remove-Item -LiteralPath $folder -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Evidence: $report"
}
