#requires -Version 5.1
<#
.SYNOPSIS
    Verify that the locally linked Supabase project is LENZI-DEV before any
    future migration review or apply.

.DESCRIPTION
    This guard is read-only. It reads supabase/.temp/project-ref and refuses to
    continue unless the ref is exactly the approved development project:
        ediknwhkkiupzjjdeoof  (LENZI-DEV)

    It explicitly rejects the Production project:
        hzpaxwnswiokkpxurlro  (lenzi)

    It does not connect to Supabase, does not run migrations, does not print
    secrets, and exits non-zero on any failure.

.PARAMETER ProjectRefFile
    Optional override for the project-ref file path. Intended for local tests.

.PARAMETER ExpectedRef
    Optional override for the expected development ref. Do not use this to
    bypass the guard in normal operation.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/verify-supabase-target.ps1

.EXAMPLE
    pwsh -File scripts/verify-supabase-target.ps1
#>
[CmdletBinding()]
param(
    [string]$ProjectRefFile = "",
    [string]$ExpectedRef = "ediknwhkkiupzjjdeoof"
)

$ErrorActionPreference = "Stop"

$ProductionRef = "hzpaxwnswiokkpxurlro"
$DevelopmentName = "LENZI-DEV"

function Stop-Guard {
    param([string]$Message)

    Write-Host "FAIL: $Message" -ForegroundColor Red
    Write-Host "No migration or database connection was performed." -ForegroundColor Yellow
    exit 1
}

$repoRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ProjectRefFile)) {
    $ProjectRefFile = Join-Path $repoRoot "supabase/.temp/project-ref"
}

if (-not (Test-Path -LiteralPath $ProjectRefFile -PathType Leaf)) {
    Stop-Guard "Linked project ref file was not found at '$ProjectRefFile'. Run 'supabase link --project-ref $ExpectedRef' first."
}

try {
    $raw = Get-Content -LiteralPath $ProjectRefFile -Raw -ErrorAction Stop
}
catch {
    Stop-Guard "Linked project ref file could not be read at '$ProjectRefFile'."
}

if ($null -eq $raw) {
    Stop-Guard "Linked project ref file is empty at '$ProjectRefFile'."
}

$ref = $raw.Trim()

if ([string]::IsNullOrWhiteSpace($ref)) {
    Stop-Guard "Linked project ref file is empty at '$ProjectRefFile'."
}

if ($ref -eq $ProductionRef) {
    Stop-Guard "The linked project is Production ('$ProductionRef'). Production must never be used for development migrations or security testing."
}

if ($ref -ne $ExpectedRef) {
    Stop-Guard "The linked project ref is '$ref', not the approved development ref '$ExpectedRef'."
}

Write-Host "OK: environment      = Development" -ForegroundColor Green
Write-Host "OK: project name     = $DevelopmentName" -ForegroundColor Green
Write-Host "OK: project ref      = $ref" -ForegroundColor Green
Write-Host "OK: Production ref '$ProductionRef' was rejected if present." -ForegroundColor Green
Write-Host ""
Write-Host "This check is read-only. No migration was applied and no database connection was made." -ForegroundColor Cyan
exit 0
