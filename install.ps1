#Requires -Version 7
# Bootstrap do DevIAKit (PowerShell 7+): checa Node >= 20 e delega ao CLI.
param(
  [switch]$DryRun,
  [ValidateSet('minimal', 'full')]$Profile = 'full',
  [switch]$SkipDeps,
  [switch]$Yes
)
$ErrorActionPreference = 'Stop'

if ($PSVersionTable.PSVersion.Major -lt 7) {
  Write-Error 'PowerShell 7+ é necessário.'
  exit 1
}

$nodeVersion = $null
try { $nodeVersion = (& node -p 'process.versions.node') } catch { }
if (-not $nodeVersion -or [int]($nodeVersion.Split('.')[0]) -lt 20) {
  [Console]::Error.WriteLine('Node.js >= 20 não encontrado. Instale com: winget install OpenJS.NodeJS.LTS')
  exit 1
}

$cli = if ($env:DEVIAKIT_CLI) { $env:DEVIAKIT_CLI } else { Join-Path $PSScriptRoot 'cli/bin/deviakit.mjs' }
$argv = @('install')
if ($DryRun) { $argv += '--dry-run' }
$argv += @('--profile', $Profile)
if ($SkipDeps) { $argv += '--skip-deps' }
if ($Yes) { $argv += '--yes' }
& node $cli @argv
exit $LASTEXITCODE
