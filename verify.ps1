[CmdletBinding()]
param(
    [string]$Target = (Join-Path $env:USERPROFILE '.config\herdr-app')
)

$ErrorActionPreference = 'Stop'
$mods = @('appearance', 'code-editor', 'ce-tab-menu', 'pane-equalize', 'tabs-plus', 'win-toast')

$herdr = Get-Command herdr-app -ErrorAction SilentlyContinue
if (-not $herdr) { throw 'herdr-app not found in PATH' }

foreach ($m in $mods) {
    Write-Host "== check mods/$m" -ForegroundColor Cyan
    & herdr-app check (Join-Path $Target "mods\$m")
    if ($LASTEXITCODE -ne 0) { throw "herdr-app check failed: $m" }
}

$statusRaw = & herdr-app status | Out-String
$status = $statusRaw | ConvertFrom-Json
$errors = @($status.errors)
if ($errors.Count -gt 0) { throw ("herdr-app status errors: " + ($errors -join '; ')) }

Write-Host 'OK: all mods passed; herdr-app status errors = []'
