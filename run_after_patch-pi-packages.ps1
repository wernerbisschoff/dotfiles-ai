#Requires -Version 5.1
<#
.SYNOPSIS
    Re-apply the local pi package patches (Windows port of
    run_after_patch-acp-summary-budget.sh and run_after_patch-piolium-model.sh).

.DESCRIPTION
    Local package workarounds rewrite individual lines in installed package
    sources. Replacements are literal and idempotent; absent packages are
    skipped, so this survives package updates and optional installations.

    1. billion-context-pi-lean budgets every summary at
       ceil(summaryMaxChars / 3) tokens (6667 by default) and calls complete()
       with no reasoning level. Reasoning models spend that budget thinking, so
       large ranges fail with "compression model hit its output limit" and idle
       auto-compaction degrades to the caller fallback every time. The patch
       raises the ceiling (still 3x the char budget, capped at 32768); returned
       summaries stay bounded by the existing maxSummaryLength validator.

    2. Piolium resolves bundled agent model preferences across authenticated
       providers. Ignore agent model declarations and inherit the active model
       to avoid selecting a separately billed provider.

    Pi loads these files at startup - restart pi to pick the patches up.
#>
$ErrorActionPreference = 'Stop'

$HomeDir = [Environment]::GetFolderPath('UserProfile')

function Update-SourceLine {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Original,
        [Parameter(Mandatory)][string]$Patched,
        [Parameter(Mandatory)][string]$Label
    )

    if (-not (Test-Path -LiteralPath $Path)) {
        Write-Output "[SKIP] $Label not installed"
        return
    }

    $text = [System.IO.File]::ReadAllText($Path)

    if ($text.Contains($Patched)) {
        Write-Output "[OK] $Label already patched"
        return
    }

    if (-not $text.Contains($Original)) {
        Write-Warning "${Label}: target line not found - patch skipped (upstream changed it?)"
        return
    }

    try {
        [System.IO.File]::WriteAllText(
            $Path,
            $text.Replace($Original, $Patched),
            (New-Object System.Text.UTF8Encoding($false))
        )
        Write-Output "[OK] Patched $Label (restart pi to load it)"
    }
    catch {
        Write-Warning "${Label}: could not write $Path - $($_.Exception.Message)"
    }
}

$nodeModules = Join-Path $HomeDir '.pi\agent\npm\node_modules'

Update-SourceLine `
    -Path (Join-Path $nodeModules 'billion-context-pi-lean\dist\index.js') `
    -Original '  const maxTokens = Math.max(256, Math.ceil((input.summaryMaxChars ?? 2e4) / 3));' `
    -Patched '  const maxTokens = Math.min(32768, Math.max(8192, Math.ceil((input.summaryMaxChars ?? 2e4) / 3) * 3));' `
    -Label 'ACP summary budget (billion-context-pi-lean)'

# Keep Piolium audit agents on the active model instead of resolving bundled
# Sonnet/Opus preferences through another, separately billed provider.
Update-SourceLine `
    -Path (Join-Path $nodeModules '@vigolium\piolium\extensions\piolium\agent-runner.ts') `
    -Original 'const resolvedModel = resolveAgentModel(options.agent.model, options.model, options.modelRegistry);' `
    -Patched 'const resolvedModel = options.model;' `
    -Label 'Piolium active model inheritance'

# Backport tintinweb/pi-subagents#517: refresh after the session is ready.
$fleet = Join-Path $nodeModules '@tintinweb\pi-subagents'
$manifest = Join-Path $fleet 'package.json'
$source = Join-Path $fleet 'src\index.ts'
if ((Test-Path -LiteralPath $manifest) -and (Test-Path -LiteralPath $source)) {
    $version = (Get-Content -Raw -LiteralPath $manifest | ConvertFrom-Json).version
    $guard = 'if (!record.isBackground || !isTopLevelAgent(record)) return;'
    $refresh = 'if (record.session && record.workflowId === undefined) fleet.update();'
    $text = [System.IO.File]::ReadAllText($source)
    if ($text.Contains($refresh)) { exit 0 }
    if ($version -ne '0.27.0' -or $text.IndexOf($guard) -ne $text.LastIndexOf($guard)) {
        Write-Warning "FleetView patch skipped: check pi-subagents $version against #517"
    } else {
        Update-SourceLine -Path $source -Original $guard -Patched "$refresh`n    $guard" -Label 'FleetView session refresh'
    }
}

exit 0
