#Requires -Version 5.1
<#
.SYNOPSIS
    Upgrade pi, herdr and Pi extensions before patch-* runs (Windows port of
    run_after_maintain-ai-mise-tools.sh).

.DESCRIPTION
    Runs on every apply, like the shell twin, so `mise upgrade --bump` keeps the
    shims current. Always exits 0: an offline machine must not fail an apply.
#>
# 'Continue', not 'Stop': these calls redirect native stderr with 2>&1, and 'Stop'
# turns mise's progress lines into a terminating NativeCommandError. Exit codes
# are checked explicitly below.
$ErrorActionPreference = 'Continue'

if (-not (Get-Command mise -ErrorAction SilentlyContinue)) {
    Write-Output '[SKIP] mise not installed'
    exit 0
}

$null = & mise upgrade --bump npm:@earendil-works/pi-coding-agent 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Warning 'mise upgrade --bump pi failed (offline?)'
}

$null = & mise upgrade --bump herdr 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Output '[SKIP] herdr is not available on this platform'
}

if (Get-Command pi -ErrorAction SilentlyContinue) {
    & pi update --extensions --no-approve
    if ($LASTEXITCODE -ne 0) {
        Write-Warning 'Pi extension update failed; continuing'
    }
} else {
    Write-Warning 'Pi not found; skipping extension update'
}

exit 0
