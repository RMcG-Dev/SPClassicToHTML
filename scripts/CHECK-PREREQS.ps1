<#
.SYNOPSIS
    READ-ONLY - checks the local development prerequisites for Classic to HTML Pages.

.DESCRIPTION
    LOCAL ONLY. Makes no tenant calls and changes nothing. Checks:
      - PowerShell 7.4 or later
      - PnP.PowerShell 2.x or 3.x installed (Get-Module -ListAvailable)
      - Node.js 22.14+ (22.x), 24.x or 26.x (SPFx 1.24.2 support matrix, FINDINGS F-03)
      - npm present
      - git present
    Exit code 0 when every required check passes, 1 otherwise.

.EXAMPLE
    pwsh ./scripts/CHECK-PREREQS.ps1
#>
[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$results = [System.Collections.Generic.List[object]]::new()

function Add-Result {
    param([string]$Check, [bool]$Ok, [string]$Found, [string]$Needed)
    $results.Add([pscustomobject]@{ Check = $Check; Result = $(if ($Ok) { 'OK' } else { 'MISSING/OLD' }); Found = $Found; Needed = $Needed })
}

function Get-ToolVersion {
    # Returns the first line of '<tool> <arg>' output, or $null if the tool is not on PATH.
    param([string]$Tool, [string]$Arg)
    $cmd = Get-Command $Tool -ErrorAction SilentlyContinue
    if ($null -eq $cmd) { return $null }
    try {
        $out = & $Tool $Arg 2>$null | Select-Object -First 1
        return [string]$out
    }
    catch {
        return $null
    }
}

# PowerShell
$psv = $PSVersionTable.PSVersion
Add-Result -Check 'PowerShell' -Ok ($psv -ge [version]'7.4') -Found "$psv" -Needed '7.4 or later'

# PnP.PowerShell
$pnp = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending | Select-Object -First 1
if ($null -eq $pnp) {
    Add-Result -Check 'PnP.PowerShell' -Ok $false -Found 'not installed' -Needed '2.x or 3.x (Install-Module PnP.PowerShell -Scope CurrentUser)'
}
else {
    Add-Result -Check 'PnP.PowerShell' -Ok ($pnp.Version.Major -ge 2) -Found "$($pnp.Version)" -Needed '2.x or 3.x'
}

# Node.js
$nodeRaw = Get-ToolVersion -Tool 'node' -Arg '-v'
if ([string]::IsNullOrWhiteSpace($nodeRaw)) {
    Add-Result -Check 'Node.js' -Ok $false -Found 'not found' -Needed '22.14+ (22.x), 24.x or 26.x'
}
else {
    $nodeOk = $false
    $m = [regex]::Match($nodeRaw.Trim(), '^v?(\d+)\.(\d+)\.(\d+)')
    if ($m.Success) {
        $major = [int]$m.Groups[1].Value
        $minor = [int]$m.Groups[2].Value
        $nodeOk = (($major -eq 22 -and $minor -ge 14) -or $major -eq 24 -or $major -eq 26)
    }
    Add-Result -Check 'Node.js' -Ok $nodeOk -Found $nodeRaw.Trim() -Needed '22.14+ (22.x), 24.x or 26.x'
}

# npm
$npmRaw = Get-ToolVersion -Tool 'npm' -Arg '-v'
Add-Result -Check 'npm' -Ok (-not [string]::IsNullOrWhiteSpace($npmRaw)) -Found $(if ($npmRaw) { $npmRaw.Trim() } else { 'not found' }) -Needed 'present (ships with Node.js)'

# git
$gitRaw = Get-ToolVersion -Tool 'git' -Arg '--version'
Add-Result -Check 'git' -Ok (-not [string]::IsNullOrWhiteSpace($gitRaw)) -Found $(if ($gitRaw) { $gitRaw.Trim() } else { 'not found' }) -Needed 'present'

$results | Format-Table -AutoSize | Out-Host

$failed = @($results | Where-Object { $_.Result -ne 'OK' })
if ($failed.Count -gt 0) {
    Write-Warning "$($failed.Count) prerequisite(s) need attention."
    exit 1
}
Write-Host 'All prerequisites found.' -ForegroundColor Green
exit 0
