#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Target = (Join-Path $env:USERPROFILE '.config\herdr-app'),
    [switch]$Force,
    [switch]$SkipVerify
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$mods = @('appearance', 'code-editor', 'ce-tab-menu', 'ce-tree-menu', 'pane-equalize', 'tabs-plus', 'win-toast')

function Write-Step([string]$Message) {
    Write-Host "== $Message" -ForegroundColor Cyan
}

function Backup-Path([string]$Path) {
    if (Test-Path -LiteralPath $Path) {
        $bak = "$Path.bak-$stamp"
        Copy-Item -LiteralPath $Path -Destination $bak -Recurse -Force
        Write-Host "backup: $bak"
    }
}

function Copy-Mod([string]$Name) {
    $src = Join-Path $repo "mods\$Name"
    $dst = Join-Path $Target "mods\$Name"
    if (-not (Test-Path -LiteralPath $src)) { throw "missing source: $src" }
    if (Test-Path -LiteralPath $dst) { Backup-Path $dst }
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
    Write-Host "copy: mods/$Name"
}

function Read-Json([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return [pscustomobject]@{} }
    $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    if ([string]::IsNullOrWhiteSpace($raw)) { return [pscustomobject]@{} }
    return ($raw | ConvertFrom-Json)
}

function Write-Json([string]$Path, $Value) {
    $json = $Value | ConvertTo-Json -Depth 20
    [IO.File]::WriteAllText($Path, $json + "`r`n", (New-Object Text.UTF8Encoding($false)))
}

function Merge-Missing($TargetObject, $Fragment, [string]$Prefix = '') {
    $changed = $false
    foreach ($prop in $Fragment.PSObject.Properties) {
        $name = $prop.Name
        $existing = $TargetObject.PSObject.Properties[$name]
        if ($null -eq $existing) {
            $TargetObject | Add-Member -NotePropertyName $name -NotePropertyValue $prop.Value -Force
            Write-Host "  + $Prefix$name"
            $changed = $true
        }
        elseif ($prop.Value -is [pscustomobject] -and $existing.Value -is [pscustomobject]) {
            if (Merge-Missing $existing.Value $prop.Value "$Prefix$name.") { $changed = $true }
        }
        elseif ($Force) {
            $existing.Value = $prop.Value
            Write-Host "  ~ $Prefix$name (force)"
            $changed = $true
        }
        else {
            Write-Host "  = $Prefix$name (kept)"
        }
    }
    return $changed
}

function Merge-Fragment([string]$FragmentName, [string]$TargetFile) {
    $fragment = Read-Json (Join-Path $repo "fragments\$FragmentName")
    $path = Join-Path $Target $TargetFile
    Backup-Path $path
    $current = Read-Json $path
    Write-Step "merge $TargetFile"
    if (Merge-Missing $current $fragment) {
        Write-Json $path $current
        Write-Host "wrote: $path"
    }
    else {
        Write-Host "no changes: $path"
    }
}

New-Item -ItemType Directory -Force -Path $Target | Out-Null

Write-Step "install to $Target"
foreach ($m in $mods) { Copy-Mod $m }

New-Item -ItemType Directory -Force -Path (Join-Path $Target 'layouts') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Target 'themes') | Out-Null
foreach ($layout in @('main-equalize.json', 'main-equalize-style-only.json')) {
    $src = Join-Path $repo "layouts\$layout"
    $dst = Join-Path $Target "layouts\$layout"
    Backup-Path $dst
    Copy-Item -LiteralPath $src -Destination $dst -Force
    Write-Host "copy: layouts/$layout"
}
$themeSrc = Join-Path $repo 'themes\vercel-soft.json'
$themeDst = Join-Path $Target 'themes\vercel-soft.json'
Backup-Path $themeDst
Copy-Item -LiteralPath $themeSrc -Destination $themeDst -Force
Write-Host 'copy: themes/vercel-soft.json'

Merge-Fragment 'settings-fragment.json' 'settings.json'
Merge-Fragment 'keys-fragment.json' 'keys.json'

$bg = Join-Path $Target 'backgrounds\wallpaper.jpg'
if (-not (Test-Path -LiteralPath $bg)) {
    Write-Warning "background image missing: $bg - add one, or change the layout root background to 'canvas'."
}

if (-not $SkipVerify) {
    $herdr = Get-Command herdr-app -ErrorAction SilentlyContinue
    if (-not $herdr) {
        Write-Warning 'herdr-app not found in PATH; skipped checks. Run verify.ps1 after opening a new terminal.'
    }
    else {
        foreach ($m in $mods) {
            Write-Step "check mods/$m"
            # herdr-app.exe is a GUI-subsystem program: a plain call returns at once,
            # so $LASTEXITCODE is $null and a passing check looks like a failure.
            # Its errors also go to stderr, which becomes a terminating
            # NativeCommandError under $ErrorActionPreference = 'Stop'.
            # Wrap with cmd /c: merged output, real wait, reliable exit code.
            # Keep these comments ASCII: this file is UTF-8 without a BOM and
            # Windows PowerShell 5.1 decodes it as ANSI, garbling CJK and
            # swallowing the following line.
            $checkLine = 'herdr-app check "' + (Join-Path $Target "mods\$m") + '" 2>&1'
            $checkText = (& cmd.exe /c $checkLine | Out-String).Trim()
            $checkCode = $LASTEXITCODE
            if ($checkText) { Write-Host $checkText }
            if ($checkCode -ne 0 -and $checkText -notmatch 'check passed') {
                throw "herdr-app check failed: $m"
            }
        }
        $statusRaw = & herdr-app status | Out-String
        $status = $null
        try { $status = $statusRaw | ConvertFrom-Json } catch { }
        if ($null -eq $status) {
            Write-Warning 'herdr-app status failed (is the app running?); checks are done, verify status later.'
        }
        elseif (@($status.errors).Count -gt 0) {
            throw ("herdr-app status errors: " + (@($status.errors) -join '; '))
        }
        else {
            Write-Host 'OK: herdr-app status errors = []'
        }
    }
}

Write-Host 'done.'
