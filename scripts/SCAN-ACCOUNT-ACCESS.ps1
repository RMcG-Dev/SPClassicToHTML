<#
.SYNOPSIS
    WRITE SCRIPT - adds or removes ONE account as site collection administrator on an EXPLICIT list of sites,
    with an audit log. Used to give the scanning account full read access for an assessment, and to take
    it away again afterwards.

.DESCRIPTION
    ##########################################################################################
    #  WRITE SCRIPT - changes site collection administrators on the listed sites only.       #
    ##########################################################################################

    Why: the Classic to HTML Pages scan runs as the signed-in user. To see every page, web part and
    setting it must be a site collection administrator of each site in scope; otherwise the coverage
    statement reports partial or access-denied sites (PERMISSIONS.md). Grant access only for the
    assessment, remove it afterwards, and keep the audit CSV as the record of both.

    -Action Add
        Reads the current site collection administrators first (Get-PnPSiteCollectionAdmin, from a
        connection to the site). If the account is already an administrator, nothing changes and the
        audit row says "no-op (already admin)" with PreviousState "admin" - so a later Remove with
        -RespectPriorState keeps it. Otherwise it adds the account as an ADDITIONAL (secondary)
        administrator with Set-PnPTenantSite -Identity <site> -Owners <account> from the admin
        connection (documented: "Existing administrators will stay"; works when you are a SharePoint
        Administrator but not an admin of that site). If the current administrators cannot be read
        (you are not an admin of that site, the usual case for a SharePoint Administrator), Add
        REFUSES that site and changes nothing, unless you pass -AllowUnknownPriorState. With that
        switch the add happens and PreviousState is recorded as "unknown"; a later Remove with
        -RespectPriorState keeps such sites unless you also pass -RemoveWhereUnknown there (review M5:
        otherwise the scan account would keep standing admin rights).
    -Action Remove
        Reads the current administrators from a connection to the site (you must be able to read
        them, for example because you are the scan account yourself). Skips sites where the account
        is not an administrator. Never removes the site's primary administrator
        (Get-PnPTenantSite .Owner). With -RespectPriorState (recommended) it reads the audit log and
        removes the account only where an earlier, real (not -WhatIf) Add for the same site and
        account recorded PreviousState "not-admin"; everything else is kept and listed. Removal uses
        Remove-PnPSiteCollectionAdmin -Owners <account> on a connection to that site (documented:
        other administrators remain).

    Refusals (before any change):
      - no -SiteListPath, a missing or empty list, a wildcard (*) anywhere in it;
      - any URL that is not https://<tenant>.sharepoint.com/... on the SAME tenant as -AdminUrl
        (OneDrive -my hosts and the admin centre itself are refused too);
      - protected site names (SharePointSearchDirectoryAgent);
      - an account that is not a plain UPN.
    It never touches a site that is not in the list. Every site URL is re-checked against the list
    immediately before each write.

    Audit log (-AuditLogPath, CSV, appended, also under -WhatIf):
      TimestampUtc, Action, Site, Account, Result, PreviousState, Operator, WhatIf
    Operator is the signed-in user read from the admin connection (Get-PnPWeb -Includes CurrentUser),
    or $env:USERNAME if that cannot be read. Keep the audit CSV outside the repository.

    Confirmation: unless -WhatIf, you must type the NUMBER of sites in the list. Because
    ConfirmImpact is High, PowerShell then also asks before each change; answer [A] Yes to All once
    you are happy.

    Requirements: PowerShell 7.4+, PnP.PowerShell 2.x or 3.x, your own Entra ID app registration
    (-ClientId), SharePoint Administrator role.

    CMDLET VERIFICATION (read 2026-12-05 from
    https://raw.githubusercontent.com/pnp/powershell/dev/documentation/<Cmdlet>.md):
      | Cmdlet                        | Parameters used                                  | Result   |
      |-------------------------------|--------------------------------------------------|----------|
      | Connect-PnPOnline             | -Url -Interactive -ClientId -ReturnConnection    | verified |
      | Get-PnPTenantSite             | -Identity                                        | verified |
      | Set-PnPTenantSite             | -Identity -Owners (adds secondary admins; "Existing administrators will stay") | verified |
      | Get-PnPSiteCollectionAdmin    | -Connection                                      | verified |
      | Remove-PnPSiteCollectionAdmin | -Owners -Connection ("All existing site collection administrators not included in this command will remain") | verified |
      | Add-PnPSiteCollectionAdmin    | not used: "You must be a Site Collection Admin to run this command. Use Set-PnPTenantSite -Owners if you are not" | verified |
      | Get-PnPWeb                    | -Includes CurrentUser                            | verified (parameter); CurrentUser as an include is UNVERIFIED, falls back to $env:USERNAME |
    UNVERIFIED (no tenant was contacted when this script was written): the property names on the
    objects returned by Get-PnPSiteCollectionAdmin (LoginName, Email are standard CSOM User
    properties); the not-found error text of Get-PnPTenantSite.

.PARAMETER Action
    Add or Remove.
.PARAMETER SiteListPath
    Required. A .txt file with one site URL per line (blank lines and lines starting with # ignored),
    or a .csv file with a Url (or SiteUrl) column.
.PARAMETER Account
    UPN of the scanning account, for example scan.account@contoso.onmicrosoft.com.
.PARAMETER AdminUrl
    The SharePoint admin centre, https://<tenant>-admin.sharepoint.com.
.PARAMETER ClientId
    Application (client) id of your Entra ID app registration for PnP interactive sign-in.
.PARAMETER AuditLogPath
    Required. CSV audit log; rows are appended.
.PARAMETER RespectPriorState
    With -Action Remove: only remove where the audit log shows this script added the account.
.PARAMETER AllowUnknownPriorState
    With -Action Add: also add on sites whose current administrators cannot be read (recorded as
    PreviousState "unknown"). Without it those sites are refused and nothing changes.
.PARAMETER RemoveWhereUnknown
    With -Action Remove -RespectPriorState: also remove where the earlier Add recorded "unknown".
    Use it when you know the scan account was not an administrator of those sites before the Add.

.EXAMPLE
    ./scripts/SCAN-ACCOUNT-ACCESS.ps1 -Action Add -SiteListPath C:\Projects\c2h-local\scan-sites.txt -Account scan.account@contoso.onmicrosoft.com -AdminUrl https://contoso-admin.sharepoint.com -ClientId 00000000-0000-0000-0000-000000000000 -AuditLogPath C:\Projects\c2h-local\scan-access-audit.csv -WhatIf

.EXAMPLE
    ./scripts/SCAN-ACCOUNT-ACCESS.ps1 -Action Remove -RespectPriorState -SiteListPath C:\Projects\c2h-local\scan-sites.txt -Account scan.account@contoso.onmicrosoft.com -AdminUrl https://contoso-admin.sharepoint.com -ClientId 00000000-0000-0000-0000-000000000000 -AuditLogPath C:\Projects\c2h-local\scan-access-audit.csv
#>
#Requires -Version 7.4
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Add', 'Remove')]
    [string]$Action,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$SiteListPath,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[^@\s,;*]+@[^@\s,;*]+\.[^@\s,;*]+$')]
    [string]$Account,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^https://[a-z0-9-]+-admin\.sharepoint\.com/?$')]
    [string]$AdminUrl,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string]$ClientId,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$AuditLogPath,

    [switch]$RespectPriorState,

    [switch]$AllowUnknownPriorState,

    [switch]$RemoveWhereUnknown
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

$ProtectedSiteNames = @('SharePointSearchDirectoryAgent')
$AdminUrl = $AdminUrl.TrimEnd('/')
$adminHost = ([uri]$AdminUrl).Host.ToLowerInvariant()
$TenantName = $adminHost.Split('.')[0] -replace '-admin$', ''
$TenantHost = "$TenantName.sharepoint.com"
$results = [System.Collections.Generic.List[object]]::new()

# ---------------------------------------------------------------------------------------------
# Read-only helpers
# ---------------------------------------------------------------------------------------------
function ConvertTo-SiteKey {
    param([string]$Url)
    return $Url.Trim().TrimEnd('/').ToLowerInvariant()
}

function Read-SiteList {
    # Local file only. Returns normalised site URLs; throws on anything unsafe.
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Refused: the site list $Path does not exist. An explicit list of sites is required."
    }
    $raw = @()
    if ($Path.EndsWith('.csv', [StringComparison]::OrdinalIgnoreCase)) {
        $rows = @(Import-Csv -LiteralPath $Path)
        foreach ($r in $rows) {
            $col = $r.PSObject.Properties | Where-Object { $_.Name -in @('Url', 'SiteUrl') } | Select-Object -First 1
            if ($null -eq $col) {
                throw "Refused: $Path has no Url or SiteUrl column."
            }
            $raw += "$($col.Value)"
        }
    }
    else {
        $raw = @(Get-Content -LiteralPath $Path -Encoding utf8)
    }
    $sites = [System.Collections.Generic.List[string]]::new()
    foreach ($line in $raw) {
        $t = "$line".Trim()
        if ($t.Length -eq 0 -or $t.StartsWith('#')) { continue }
        if ($t.Contains('*') -or $t.Contains('?')) {
            throw "Refused: wildcards are not allowed in the site list ('$t'). List every site explicitly."
        }
        $uri = $null
        if (-not [uri]::TryCreate($t, [UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -ne 'https') {
            throw "Refused: '$t' is not an absolute https URL."
        }
        if ($uri.Host.ToLowerInvariant() -ne $TenantHost) {
            throw "Refused: '$t' is not on the tenant of the admin URL ($TenantHost). OneDrive, admin centre and other tenants' URLs are not accepted."
        }
        if (-not [string]::IsNullOrEmpty($uri.Query) -or -not [string]::IsNullOrEmpty($uri.Fragment)) {
            throw "Refused: '$t' contains a query or fragment; give the site URL only."
        }
        $path = $uri.AbsolutePath.TrimEnd('/')
        if ($path -ne '' -and $path -notmatch '^/(sites|teams)/[^/]+$') {
            throw "Refused: '$t' is not a site collection URL (expected https://$TenantHost/sites/<name>, /teams/<name> or the root site)."
        }
        foreach ($p in $ProtectedSiteNames) {
            if ($path.IndexOf($p, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                throw "Refused: '$t' is a protected site ($p)."
            }
        }
        $key = ConvertTo-SiteKey ("https://$($uri.Host)$path")
        if (-not $sites.Contains($key)) {
            $sites.Add($key)
        }
    }
    if ($sites.Count -eq 0) {
        throw "Refused: the site list $Path is empty. An explicit list of sites is required."
    }
    return , $sites
}

function Assert-ListedSite {
    # SAFETY: a write may only target a site from the list, on the admin URL's tenant.
    param([string]$Site)
    if (-not $script:SiteSet.Contains((ConvertTo-SiteKey $Site))) {
        throw "SAFETY STOP: $Site is not in the site list."
    }
    if (([uri]$Site).Host.ToLowerInvariant() -ne $TenantHost) {
        throw "SAFETY STOP: $Site is not on tenant $TenantHost."
    }
}

function Assert-AdminConnection {
    param($Connection)
    if ($null -eq $Connection -or -not (ConvertTo-SiteKey $Connection.Url).StartsWith((ConvertTo-SiteKey $AdminUrl))) {
        throw 'SAFETY STOP: the admin connection is not the expected admin centre.'
    }
}

function Assert-SiteConnection {
    param($Connection, [string]$Site)
    if ($null -eq $Connection -or (ConvertTo-SiteKey $Connection.Url) -ne (ConvertTo-SiteKey $Site)) {
        throw "SAFETY STOP: the site connection does not point at $Site."
    }
}

function Test-IsAccount {
    # True when a user object returned by Get-PnPSiteCollectionAdmin is the account (UPN match).
    param($User)
    $login = "$($User.LoginName)"
    $email = ''
    if ($null -ne $User.PSObject.Properties['Email']) { $email = "$($User.Email)" }
    return ($login.EndsWith("|$Account", [StringComparison]::OrdinalIgnoreCase) -or $login.Equals($Account, [StringComparison]::OrdinalIgnoreCase) -or $email.Equals($Account, [StringComparison]::OrdinalIgnoreCase))
}

function Get-PreviousState {
    # Read-only. Returns @{ State = 'admin' | 'not-admin' | 'unknown'; Connection; Note }.
    param([string]$Site)
    try {
        $conn = Connect-PnPOnline -Url $Site -Interactive -ClientId $ClientId -ReturnConnection
        Assert-SiteConnection -Connection $conn -Site $Site
        $admins = @(Get-PnPSiteCollectionAdmin -Connection $conn -ErrorAction Stop)
        $isAdmin = @($admins | Where-Object { Test-IsAccount $_ }).Count -gt 0
        return @{ State = $(if ($isAdmin) { 'admin' } else { 'not-admin' }); Connection = $conn; Note = '' }
    }
    catch {
        if ($_.Exception.Message -like 'SAFETY STOP*') { throw }
        return @{ State = 'unknown'; Connection = $null; Note = $_.Exception.Message }
    }
}

function Add-AuditRow {
    # Appends one row to the local audit CSV (also under -WhatIf; the WhatIf column says so).
    param([string]$Site, [string]$Result, [string]$PreviousState)
    $row = [pscustomobject]@{
        TimestampUtc = (Get-Date).ToUniversalTime().ToString('o')
        Action = $Action
        Site = $Site
        Account = $Account
        Result = $Result
        PreviousState = $PreviousState
        Operator = $script:Operator
        WhatIf = $(if ($WhatIfPreference) { 'yes' } else { 'no' })
    }
    $row | Export-Csv -LiteralPath $AuditLogPath -Append -NoTypeInformation -Encoding utf8 -WhatIf:$false
    $results.Add($row)
}

function Get-PriorAddState {
    # Read-only (local file). The PreviousState of the latest real Add for this site and account,
    # or $null when the audit log has none.
    param([string]$Site)
    if (-not (Test-Path -LiteralPath $AuditLogPath -PathType Leaf)) { return $null }
    $rows = @(Import-Csv -LiteralPath $AuditLogPath | Where-Object {
            $_.Action -eq 'Add' -and $_.WhatIf -eq 'no' -and (ConvertTo-SiteKey $_.Site) -eq (ConvertTo-SiteKey $Site) -and $_.Account -ieq $Account -and $_.Result -notlike 'failed*' -and $_.Result -notlike 'declined*'
        })
    if ($rows.Count -eq 0) { return $null }
    return $rows[-1].PreviousState
}

# ---------------------------------------------------------------------------------------------
# Pre-flight checks (local only)
# ---------------------------------------------------------------------------------------------
$siteList = Read-SiteList -Path $SiteListPath
$script:SiteSet = [System.Collections.Generic.HashSet[string]]::new([string[]]$siteList)

$pnp = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending | Select-Object -First 1
if ($null -eq $pnp -or $pnp.Version.Major -lt 2) {
    throw 'PnP.PowerShell 2.x or 3.x is required. Run: Install-Module PnP.PowerShell -Scope CurrentUser'
}
Import-Module PnP.PowerShell -MinimumVersion 2.0.0

Write-Host ''
Write-Host "WRITE SCRIPT - $Action site collection administrator '$Account' on $($siteList.Count) listed site(s)." -ForegroundColor Yellow
Write-Host "Tenant      : $TenantHost"
Write-Host "Audit log   : $AuditLogPath (appended)"
if ($Action -eq 'Remove') {
    Write-Host "Prior state : $(if ($RespectPriorState) { 'respected (only removes where this script added the account)' } else { 'NOT respected - consider -RespectPriorState' })"
}
$siteList | ForEach-Object { Write-Host "  $_" }
Write-Host ''

if (-not $WhatIfPreference) {
    $typed = Read-Host "Type the number of sites ($($siteList.Count)) to confirm"
    if ($typed -cne "$($siteList.Count)") {
        throw 'Confirmation did not match. Nothing was changed.'
    }
}

# ---------------------------------------------------------------------------------------------
# Admin connection and operator (read-only)
# ---------------------------------------------------------------------------------------------
$adminConn = Connect-PnPOnline -Url $AdminUrl -Interactive -ClientId $ClientId -ReturnConnection
Assert-AdminConnection -Connection $adminConn
$script:Operator = $env:USERNAME
try {
    $adminWeb = Get-PnPWeb -Includes CurrentUser -Connection $adminConn
    if ($null -ne $adminWeb.CurrentUser -and -not [string]::IsNullOrEmpty($adminWeb.CurrentUser.LoginName)) {
        $script:Operator = "$($adminWeb.CurrentUser.LoginName)"
    }
}
catch {
    Write-Verbose "Could not read the signed-in user; using `$env:USERNAME. $($_.Exception.Message)"
}

# ---------------------------------------------------------------------------------------------
# Per site
# ---------------------------------------------------------------------------------------------
foreach ($site in $siteList) {
    try {
        Assert-ListedSite -Site $site
        $tenantSite = $null
        try {
            $tenantSite = Get-PnPTenantSite -Identity $site -Connection $adminConn -ErrorAction Stop
        }
        catch {
            Add-AuditRow -Site $site -Result "failed: site not found or not readable ($($_.Exception.Message))" -PreviousState 'unknown'
            continue
        }
        $prev = Get-PreviousState -Site $site

        if ($Action -eq 'Add') {
            if ($prev.State -eq 'admin') {
                Add-AuditRow -Site $site -Result 'no-op (already admin)' -PreviousState 'admin'
                continue
            }
            if ($prev.State -eq 'unknown') {
                if ("$($tenantSite.Owner)".Equals($Account, [StringComparison]::OrdinalIgnoreCase)) {
                    Add-AuditRow -Site $site -Result 'no-op (already primary admin)' -PreviousState 'admin'
                    continue
                }
                if (-not $AllowUnknownPriorState) {
                    Add-AuditRow -Site $site -Result "refused: could not read the current administrators ($($prev.Note)); nothing changed. Re-run as an administrator of this site, or pass -AllowUnknownPriorState" -PreviousState 'unknown'
                    continue
                }
            }
            if ($PSCmdlet.ShouldProcess($site, "Add $Account as an additional site collection administrator")) {
                Assert-ListedSite -Site $site
                Assert-AdminConnection -Connection $adminConn
                Set-PnPTenantSite -Identity $site -Owners $Account -Connection $adminConn
                Add-AuditRow -Site $site -Result 'added' -PreviousState $prev.State
            }
            else {
                Add-AuditRow -Site $site -Result $(if ($WhatIfPreference) { 'would add' } else { 'declined at prompt' }) -PreviousState $prev.State
            }
            continue
        }

        # Remove
        if ($prev.State -eq 'unknown') {
            Add-AuditRow -Site $site -Result "failed: could not read the site collection administrators ($($prev.Note)); nothing changed" -PreviousState 'unknown'
            continue
        }
        if ($prev.State -eq 'not-admin') {
            Add-AuditRow -Site $site -Result 'no-op (not an admin)' -PreviousState 'not-admin'
            continue
        }
        $primary = "$($tenantSite.Owner)"
        if ($primary.Equals($Account, [StringComparison]::OrdinalIgnoreCase)) {
            Add-AuditRow -Site $site -Result 'kept (primary site collection administrator)' -PreviousState 'admin'
            continue
        }
        if ($RespectPriorState) {
            $prior = Get-PriorAddState -Site $site
            if ($null -eq $prior) {
                Add-AuditRow -Site $site -Result 'kept (no earlier Add by this script in the audit log)' -PreviousState 'admin'
                continue
            }
            if ($prior -eq 'unknown' -and $RemoveWhereUnknown) {
                Write-Verbose "$site : earlier Add recorded 'unknown'; removing because -RemoveWhereUnknown was given."
            }
            elseif ($prior -ne 'not-admin') {
                Add-AuditRow -Site $site -Result "kept (state before the earlier Add was '$prior')" -PreviousState 'admin'
                continue
            }
        }
        if ($PSCmdlet.ShouldProcess($site, "Remove $Account from the site collection administrators")) {
            Assert-ListedSite -Site $site
            Assert-SiteConnection -Connection $prev.Connection -Site $site
            $siteConn = $prev.Connection
            Remove-PnPSiteCollectionAdmin -Owners $Account -Connection $siteConn
            Add-AuditRow -Site $site -Result 'removed' -PreviousState 'admin'
        }
        else {
            Add-AuditRow -Site $site -Result $(if ($WhatIfPreference) { 'would remove' } else { 'declined at prompt' }) -PreviousState 'admin'
        }
    }
    catch {
        if ($_.Exception.Message -like 'SAFETY STOP*') { throw }
        Add-AuditRow -Site $site -Result "failed: $($_.Exception.Message)" -PreviousState 'unknown'
    }
}

Write-Host ''
Write-Host 'Summary' -ForegroundColor Cyan
$results | Select-Object Site, Result, PreviousState, WhatIf | Format-Table -AutoSize -Wrap | Out-Host
$results | Group-Object Result | Select-Object @{ n = 'Result'; e = { $_.Name } }, Count | Format-Table -AutoSize | Out-Host
Write-Host "Audit log: $AuditLogPath (keep it outside the repository; it names an account, which is personal data - keep in-tenant)"
