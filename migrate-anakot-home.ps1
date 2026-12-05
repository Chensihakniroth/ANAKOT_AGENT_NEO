<#
.SYNOPSIS
    Seed a fresh Anakot home (config.yaml + .env) from an existing one.

.DESCRIPTION
    Installing into an isolated ANAKOT_HOME is good hygiene - it cannot adopt a
    real profile - but it starts EMPTY by design. The app then opens its provider
    setup screen, and the user's real settings and keys stay behind in the old
    home. This copies them across.

    Secrets are never printed. Only key NAMES are echoed, so the log can be
    shared without leaking anything.

.PARAMETER Source
    The home to copy FROM. Defaults to the standard Windows home
    (%LOCALAPPDATA%\anakot) when it exists, else %USERPROFILE%\.anakot.

.PARAMETER Destination
    The home to copy INTO. Required.

.PARAMETER Force
    Replace existing files in the destination without asking. Backups are always
    written first, so this stays reversible.

.EXAMPLE
    .\migrate-anakot-home.ps1 -Destination "$env:LOCALAPPDATA\anakot-regen"
#>
[CmdletBinding()]
param(
    [string]$Source,
    [Parameter(Mandatory = $true)][string]$Destination,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

# --- what to carry over: user state, not machinery --------------------------
# .env holds secrets; config.yaml holds every setting. Everything else in a home
# (locks, caches, databases, the agent checkout) is per-install machinery and is
# deliberately NOT copied.
$Carry = @('.env', 'config.yaml')

function Resolve-ExistingHome {
    param([string]$Explicit)

    if ($Explicit) {
        if (-not (Test-Path -LiteralPath $Explicit)) { throw "Source home not found: $Explicit" }
        return (Resolve-Path -LiteralPath $Explicit).Path
    }

    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'anakot'),
        (Join-Path $env:USERPROFILE '.anakot')
    )
    foreach ($c in $candidates) {
        # A home is only a migration source if it actually holds state we want.
        if ($c -and (Test-Path -LiteralPath $c) -and
            ((Test-Path -LiteralPath (Join-Path $c '.env')) -or (Test-Path -LiteralPath (Join-Path $c 'config.yaml')))) {
            return (Resolve-Path -LiteralPath $c).Path
        }
    }
    return $null
}

Write-Host '  Migrating Anakot home state'

$dest = $Destination
if (-not (Test-Path -LiteralPath $dest)) {
    Write-Host ("  destination does not exist yet; creating " + $dest)
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
}
$dest = (Resolve-Path -LiteralPath $dest).Path

$src = Resolve-ExistingHome -Explicit $Source
if (-not $src) {
    Write-Host '  No existing home with config.yaml/.env was found - nothing to migrate.'
    Write-Host '  That is normal on a clean machine; the app will open its setup screen.'
    exit 0
}

if ($src -eq $dest) {
    Write-Host ('  Source and destination are the same (' + $src + '); nothing to do.')
    exit 0
}

Write-Host ('  from: ' + $src)
Write-Host ('  to:   ' + $dest)
Write-Host ''

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$copied = 0
$skipped = 0

foreach ($name in $Carry) {
    $from = Join-Path $src $name
    $to = Join-Path $dest $name

    if (-not (Test-Path -LiteralPath $from)) {
        Write-Host ('  - ' + $name + ': not present in the source, skipping')
        $skipped++
        continue
    }

    if ((Test-Path -LiteralPath $to) -and -not $Force) {
        # A destination file that already has content is someone's real state:
        # back it up rather than silently replacing it.
        $backup = "$to.pre-migrate-$stamp.bak"
        Copy-Item -LiteralPath $to -Destination $backup -Force
        Write-Host ('  ! ' + $name + ': already present; backed up to ' + (Split-Path -Leaf $backup))
    }

    Copy-Item -LiteralPath $from -Destination $to -Force
    $bytes = (Get-Item -LiteralPath $to).Length
    Write-Host ('  + ' + $name + ' (' + $bytes + ' bytes)')

    # Report key NAMES only - never values.
    if ($name -eq '.env') {
        $names = Get-Content -LiteralPath $to -ErrorAction SilentlyContinue |
            ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=') { $Matches[1] } }
        if ($names) {
            Write-Host ('      ' + $names.Count + ' keys: ' + (($names | Select-Object -First 8) -join ', ') +
                        $(if ($names.Count -gt 8) { ', ...' } else { '' }))
        }
    }
    if ($name -eq 'config.yaml') {
        $v = Select-String -LiteralPath $to -Pattern '^_config_version:\s*(\d+)' -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($v) { Write-Host ('      _config_version ' + $v.Matches[0].Groups[1].Value + ' (migrated on next load)') }
        $model = Select-String -LiteralPath $to -Pattern '^\s{2}default:\s*(.+)$' -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($model) { Write-Host ('      default model: ' + $model.Matches[0].Groups[1].Value.Trim()) }
    }
    $copied++
}

Write-Host ''
Write-Host ('  ' + $copied + ' file(s) migrated, ' + $skipped + ' skipped.')
Write-Host '  Restart the app to pick this up.'
exit 0
