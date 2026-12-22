#Requires -Version 5.1
<#
.SYNOPSIS
    Re-apply the local pi package patches (Windows port of
    run_after_patch-acp-summary-budget.sh, run_after_patch-pi-lens-tool-schema.sh,
    run_after_patch-piolium-model.sh, and run_after_patch-pi-tui-rex-resize.sh).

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

    2. pi-lens declares `commandArguments: Type.Array(Type.Unknown())`, which
       serialises to {"type":"array","items":{}}. OpenAI-compatible upstreams
       reject the whole tool list with invalid_function_parameters ("schema must
       have a 'type' key"), which fails any request carrying the full tool list
       - including ACP summaries. Unsafe is the only typebox constructor that
       keeps "any JSON value" while emitting a `type` key.

    3. Piolium resolves bundled agent model preferences across authenticated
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

Update-SourceLine `
    -Path (Join-Path $nodeModules 'pi-lens\dist\index.js') `
    -Original 'commandArguments: Type.Optional(Type.Array(Type.Unknown(), {' `
    -Patched 'commandArguments: Type.Optional(Type.Array(Type.Unsafe({ type: ["string", "number", "boolean", "null"] }), {' `
    -Label 'pi-lens lsp_navigation schema'

# Keep Piolium audit agents on the active model instead of resolving bundled
# Sonnet/Opus preferences through another, separately billed provider.
Update-SourceLine `
    -Path (Join-Path $nodeModules '@vigolium\piolium\extensions\piolium\agent-runner.ts') `
    -Original 'const resolvedModel = resolveAgentModel(options.agent.model, options.model, options.modelRegistry);' `
    -Patched 'const resolvedModel = options.model;' `
    -Label 'Piolium active model inheritance'

# Rex shares terminal ownership between clients with different pane sizes, and
# every ownership flip resizes the PTY. Pi's regular-mode TUI answers any width
# or height change - and several shrink/viewport fallbacks - with a full redraw
# that clears scrollback and replays the whole conversation, which flickers,
# jumps back through history, and (on the iPhone client) splits and repeats
# paragraphs. For Rex sessions, redraw only the visible viewport on every
# full-redraw path and keep scrollback.
$pkgRoot = $null
if (Get-Command mise -ErrorAction SilentlyContinue) {
    $pkgRoot = (& mise where 'npm:@earendil-works/pi-coding-agent' 2>$null | Select-Object -First 1)
}
if (-not $pkgRoot -or -not (Test-Path -LiteralPath $pkgRoot)) {
    Write-Output '[SKIP] pi-tui Rex resize redraw not installed'
} else {
    $chunk = Get-ChildItem -Path (Join-Path $pkgRoot 'node_modules\.mise') -Filter '*.js' -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like '*pi-coding-agent*dist\bundle\chunks\*' } |
        Where-Object { [System.IO.File]::ReadAllText($_.FullName).Contains('function isTermuxSession(){return!!process.env.TERMUX_VERSION}') } |
        Select-Object -First 1
    if (-not $chunk) {
        Write-Warning 'pi-tui bundled chunk not found - patch skipped (upstream changed it?)'
    } else {
        $chunkPath = $chunk.FullName
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'function isTermuxSession(){return!!process.env.TERMUX_VERSION}' `
            -Patched 'function isRexSession(){return!!(process.env.REX_BLOCK||process.env.TERM_PROGRAM==="rex")}function isTermuxSession(){return!!process.env.TERMUX_VERSION}' `
            -Label 'pi-tui Rex session detection'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'fullRender=clear=>{this.fullRedrawCount+=1;' `
            -Patched 'fullRender=(clear,viewportOnly=!1)=>{let firstLine=viewportOnly?Math.max(0,newLines.length-height):0;this.fullRedrawCount+=1;' `
            -Label 'pi-tui Rex viewport fullRender'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'output2.append("\x1B[2J\x1B[H\x1B[3J")' `
            -Patched 'output2.append(viewportOnly?"\x1B[2J\x1B[H":"\x1B[2J\x1B[H\x1B[3J")' `
            -Label 'pi-tui Rex viewport clear'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'for(let i=0;i<newLines.length;i++){i>0&&output2.append(' `
            -Patched 'for(let i=firstLine;i<newLines.length;i++){i>firstLine&&output2.append(' `
            -Label 'pi-tui Rex viewport line range'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'this.previousViewportTop=Math.max(0,bufferLength-height),this.positionHardwareCursor(cursorPos,newLines.length),this.commitFrame(frame),this.previousWidth=width,this.previousHeight=height}' `
            -Patched 'this.previousViewportTop=Math.max(0,bufferLength-height);const hardwareCursorPos=viewportOnly&&cursorPos&&cursorPos.row<firstLine?{...cursorPos,row:firstLine}:cursorPos;this.positionHardwareCursor(hardwareCursorPos,newLines.length),this.commitFrame(frame),this.previousWidth=width,this.previousHeight=height}' `
            -Label 'pi-tui Rex viewport cursor clamp'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'if(widthChanged){logRedraw(`terminal width changed (${this.previousWidth} -> ${width})`),fullRender(!0);return}' `
            -Patched 'if(widthChanged){logRedraw(`terminal width changed (${this.previousWidth} -> ${width})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex width resize redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'if(heightChanged&&!isTermuxSession()){logRedraw(`terminal height changed (${this.previousHeight} -> ${height})`),fullRender(!0);return}' `
            -Patched 'if(heightChanged&&!isTermuxSession()){logRedraw(`terminal height changed (${this.previousHeight} -> ${height})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex height resize redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0);return}' `
            -Patched 'logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex clearOnShrink redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'logRedraw(`deleted lines moved viewport up (${targetRow} < ${prevViewportTop})`),fullRender(!0);return}' `
            -Patched 'logRedraw(`deleted lines moved viewport up (${targetRow} < ${prevViewportTop})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex deleted-lines redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'logRedraw(`extraLines > height (${extraLines} > ${height})`),fullRender(!0);return}' `
            -Patched 'logRedraw(`extraLines > height (${extraLines} > ${height})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex extraLines redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0);return}' `
            -Patched 'logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex firstChanged redraw'
        Update-SourceLine `
            -Path $chunkPath `
            -Original 'logRedraw(`kitty image taller than screen (${imageReservedRows} > ${height})`),fullRender(!0);return}' `
            -Patched 'logRedraw(`kitty image taller than screen (${imageReservedRows} > ${height})`),fullRender(!0,isRexSession());return}' `
            -Label 'pi-tui Rex kitty-height redraw'
    }
}

exit 0
