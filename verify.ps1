[CmdletBinding()]
param(
    [string]$Target = (Join-Path $env:USERPROFILE '.config\herdr-app')
)

$ErrorActionPreference = 'Stop'
$mods = @('appearance', 'code-editor', 'ce-tab-menu', 'ce-tree-menu', 'pane-equalize', 'tabs-plus', 'win-toast')

$herdr = Get-Command herdr-app -ErrorAction SilentlyContinue
if (-not $herdr) { throw 'herdr-app not found in PATH' }

foreach ($m in $mods) {
    Write-Host "== check mods/$m" -ForegroundColor Cyan
    # Same as install.ps1: herdr-app.exe is a GUI-subsystem program, so a plain
    # call does not wait and $LASTEXITCODE is $null; cmd /c gives a real result.
    # Keep these comments ASCII: this file is UTF-8 without a BOM and Windows
    # PowerShell 5.1 decodes it as ANSI, garbling CJK and eating the next line.
    $checkLine = 'herdr-app check "' + (Join-Path $Target "mods\$m") + '" 2>&1'
    $checkRaw = & cmd.exe /c $checkLine
    $checkCode = $LASTEXITCODE
    $checkText = ($checkRaw | Out-String).Trim()
    if ($checkText) { Write-Host $checkText }
    if ($checkCode -ne 0 -and $checkText -notmatch 'check passed') {
        throw "herdr-app check failed: $m"
    }
}

$statusRaw = & herdr-app status | Out-String
$status = $statusRaw | ConvertFrom-Json
$errors = @($status.errors)
if ($errors.Count -gt 0) { throw ("herdr-app status errors: " + ($errors -join '; ')) }

Write-Host 'OK: all mods passed; herdr-app status errors = []'
