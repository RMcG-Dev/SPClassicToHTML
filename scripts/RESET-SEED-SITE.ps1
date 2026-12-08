<#
.SYNOPSIS
    WRITE SCRIPT - moves the content that SEED-TEST-SITE.ps1 created on the named SEED site to the recycle bin.
    Never deletes the site itself and never touches anything not listed in a seed manifest.

.DESCRIPTION
    ##########################################################################################
    #  WRITE SCRIPT - removes seed content from the SEED site only (recycle bin).             #
    #  It never deletes the site collection (that stays a manual step, LIVE-RUN-COMMANDS L-9c)#
    ##########################################################################################

    Driven by one or more seed manifests written by scripts/SEED-TEST-SITE.ps1
    (seed-manifest-<SiteName>-<time>.local.json, schema classic-to-html-pages/seed-manifest,
    manifestVersion 2). Round 1 manifests (no schema field) are refused: they lack the unique ids
    this script needs; delete a Round 1 seed site as a whole with L-9c instead.

    Refuses (before any write) unless ALL of these hold:
      - -ManifestPath is given and every manifest is a version 2 seed manifest written by
        scripts/SEED-TEST-SITE.ps1, with siteCreatedBySeed = true;
      - the siteUrl in every manifest equals -SiteUrl;
      - -SiteUrl is https://<tenant>.sharepoint.com/sites/<name> and <name> is not protected
        (SharePointSearchDirectoryAgent or anything in $ProtectedSiteNames);
      - the site description carries the seed marker "Classic to HTML Pages seed site - safe to delete"
        (set by SEED-TEST-SITE.ps1);
      - you type the site name (<name>) to confirm (not needed with -WhatIf).

    What it removes (only manifest entries whose Status starts with 'Created' or 'Set'):
      homePage        If the seed run changed the seed site's welcome page (-SetEmptyWelcomePage) and
                      the welcome page is still the seed page, the previous welcome page is restored
                      (Set-PnPHomePage). If it has changed since, it is left alone and listed.
      navigationNode  Remove-PnPNavigationNode -Identity <id> -Force, only if the node with that id
                      still has the recorded title.
      file            Remove-PnPFile -ServerRelativeUrl -Recycle -Force, only if the file's current
                      UniqueId equals the recorded one (files with no recorded UniqueId are listed,
                      not removed).
      listItem        Remove-PnPListItem -List -Identity -Recycle -Force (blog post), only if the item
                      still exists and its subsite is not being removed.
      list            Remove-PnPList -Identity <id> -Recycle -Force (SeedTasks), only if the list id
                      matches the recorded id.
      web             Subsites (/publishing, /blog): ONLY with -IncludeSubsites, via Remove-PnPWeb
                      -Identity <id> -Force, only if the subsite id and URL match. SharePoint Online
                      normally moves a deleted subsite to the site collection recycle bin
                      (UNVERIFIED: Remove-PnPWeb has no -Recycle switch).
    What it keeps (listed in the log as 'kept'): the site collection, activated features, the seed
    marker, the custom script setting, the Site Assets library and S15 content updates (S1 is
    removed as a file anyway).

    Optional, Round 2: -RollbackManifestPath <file(s)> (schema classic-to-html-pages/rollback-manifest,
    written by the Convert module). For each entry under -SiteUrl it reads the file at
    serverRelativeUrl and recycles it ONLY if the current UniqueId equals entries[].uniqueId and
    (unless -IncludeModified) the current version label (_UIVersionString) equals entries[].version
    AND the file's TimeLastModified (UTC, to the second) equals entries[].modifiedAt. A page whose
    version or Modified time differs, or where either cannot be read, is listed as 'manual': in a
    library that keeps only major versions a draft save changes Modified but not the version label.
    Everything else (modified, different id, outside the site) is listed for a person to check.
    Already-gone files are reported as 'already-gone'.

    Every action (also under -WhatIf) is written to a CSV log (-LogPath; default: next to the first
    seed manifest, reset-log-<SiteName>-<time>.local.csv). URLs only; no author names.

    Confirmation behaviour:
      - -WhatIf: signs in, runs every read-only check and prints "What if: ..." for every removal.
      - Normal run: type the site name, then PowerShell asks before each removal (ConfirmImpact
        High); answer [A] Yes to All once you are happy.

    Requirements: PowerShell 7.4+, PnP.PowerShell 2.x or 3.x, your own Entra ID app registration
    (-ClientId), site owner or site collection administrator on the seed site.

    CMDLET VERIFICATION (read 2026-12-05 from
    https://raw.githubusercontent.com/pnp/powershell/dev/documentation/<Cmdlet>.md):
      | Cmdlet                   | Parameters used                                     | Result     |
      |--------------------------|-----------------------------------------------------|------------|
      | Connect-PnPOnline        | -Url -Interactive -ClientId -ReturnConnection       | verified   |
      | Get-PnPWeb               | -Includes                                           | verified   |
      | Get-PnPFile              | -Url [-AsListItem] -ThrowExceptionIfFileNotFound    | verified   |
      | Remove-PnPFile           | -ServerRelativeUrl -Recycle -Force                  | verified ("When provided, the file will be moved to recycle bin") |
      | Get-PnPListItem          | -List -Id                                           | verified   |
      | Remove-PnPListItem       | -List -Identity -Recycle -Force                     | verified ("items will be sent to the recycle bin") |
      | Get-PnPList              | -Identity                                           | verified   |
      | Remove-PnPList           | -Identity -Recycle -Force                           | verified   |
      | Get-PnPSubWeb            | -Includes ServerRelativeUrl                         | verified   |
      | Remove-PnPWeb            | -Identity -Force                                    | verified (no -Recycle parameter; recycle-bin behaviour UNVERIFIED) |
      | Get-PnPNavigationNode    | -Id                                                 | verified   |
      | Remove-PnPNavigationNode | -Identity -Force                                    | verified   |
      | Get-PnPHomePage          | -Connection                                         | verified   |
      | Set-PnPHomePage          | -RootFolderRelativeUrl                              | verified   |
    UNVERIFIED (no tenant was contacted when this script was written): not-found error texts of
    Get-PnPFile; that the UniqueId field value read with -AsListItem matches the GUID format in the
    rollback manifest (compared without braces, case-insensitive); that the File object Get-PnPFile
    returns (without -AsListItem) has TimeLastModified loaded (if not, the page is listed as manual).

.PARAMETER SiteUrl
    The seed site, https://<tenant>.sharepoint.com/sites/<name>.
.PARAMETER ManifestPath
    One or more seed manifests written by SEED-TEST-SITE.ps1 for this site. Required.
.PARAMETER ClientId
    Application (client) id of your Entra ID app registration for PnP interactive sign-in.
.PARAMETER RollbackManifestPath
    Optional Convert rollback manifest(s): recycle pages the Convert module created on the seed site.
.PARAMETER IncludeModified
    With -RollbackManifestPath: also recycle entries whose version label or Modified time changed, or
    could not be read (UniqueId must still match).
.PARAMETER IncludeSubsites
    Also remove subsites the seed run created (/publishing, /blog). Default OFF.
.PARAMETER LogPath
    CSV log path. Default: next to the first seed manifest.

.EXAMPLE
    ./scripts/RESET-SEED-SITE.ps1 -SiteUrl https://contoso.sharepoint.com/sites/ClassicSeed01 -ManifestPath C:\Projects\c2h-local\seed-manifest-ClassicSeed01-20261205-101500.local.json -ClientId 00000000-0000-0000-0000-000000000000 -WhatIf

.EXAMPLE
    ./scripts/RESET-SEED-SITE.ps1 -SiteUrl https://contoso.sharepoint.com/sites/ClassicSeed01 -ManifestPath C:\Projects\c2h-local\seed-manifest-ClassicSeed01-20261205-101500.local.json -RollbackManifestPath C:\Projects\c2h-local\rollback-manifest-run1.json -ClientId 00000000-0000-0000-0000-000000000000
#>
#Requires -Version 7.4
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^https://[a-z0-9-]+\.sharepoint\.com/sites/[A-Za-z0-9-]{3,50}/?$')]
    [string]$SiteUrl,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string[]]$ManifestPath,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string]$ClientId,

    [string[]]$RollbackManifestPath = @(),

    [switch]$IncludeModified,

    [switch]$IncludeSubsites,

    [string]$LogPath
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------------------------
$ProtectedSiteNames = @('SharePointSearchDirectoryAgent')
$SeedMarker = 'Classic to HTML Pages seed site - safe to delete'
$SeedManifestSchema = 'classic-to-html-pages/seed-manifest'
$RollbackManifestSchema = 'classic-to-html-pages/rollback-manifest'

$SiteUrl = $SiteUrl.TrimEnd('/')
$siteUri = [uri]$SiteUrl
$SiteServerRelativeUrl = $siteUri.AbsolutePath.TrimEnd('/')
$SiteName = $SiteServerRelativeUrl.Split('/')[-1]
$script:Log = [System.Collections.Generic.List[object]]::new()
$script:WebConnections = @{}

# ---------------------------------------------------------------------------------------------
# Read-only helpers
# ---------------------------------------------------------------------------------------------
function Test-UrlUnder {
    param([string]$Url, [string]$Root)
    $u = $Url.TrimEnd('/')
    $r = $Root.TrimEnd('/')
    return ($u.Equals($r, [StringComparison]::OrdinalIgnoreCase) -or $u.StartsWith($r + '/', [StringComparison]::OrdinalIgnoreCase))
}

function Assert-SeedTarget {
    # SAFETY: every removal must use a connection to the seed site (or a subsite) and target a
    # server-relative path inside the seed site.
    param($Connection, [string]$ServerRelativeUrl)
    if ($null -eq $Connection -or [string]::IsNullOrEmpty($Connection.Url)) {
        throw 'SAFETY STOP: no connection to the seed site.'
    }
    if (-not (Test-UrlUnder -Url $Connection.Url -Root $SiteUrl)) {
        throw "SAFETY STOP: the connection points at $($Connection.Url), which is not the seed site $SiteUrl."
    }
    if (-not [string]::IsNullOrEmpty($ServerRelativeUrl) -and -not (Test-UrlUnder -Url $ServerRelativeUrl -Root $SiteServerRelativeUrl)) {
        throw "SAFETY STOP: $ServerRelativeUrl is not inside the seed site $SiteServerRelativeUrl."
    }
}

function Test-SafetyStop {
    param($ErrorRecord)
    return ($ErrorRecord.Exception.Message -like 'SAFETY STOP*')
}

function Add-LogRow {
    # In-memory record; written to the CSV log at the end.
    param([string]$Source, [string]$Step, [string]$ObjectType, [string]$Url, [string]$Action, [string]$Reason)
    $script:Log.Add([pscustomobject]@{
            TimestampUtc = (Get-Date).ToUniversalTime().ToString('o')
            SiteUrl = $SiteUrl
            Source = $Source
            Step = $Step
            ObjectType = $ObjectType
            Url = $Url
            Action = $Action
            Reason = $Reason
            WhatIf = $(if ($WhatIfPreference) { 'yes' } else { 'no' })
        })
}

function Get-Prop {
    # Returns a property value of a JSON object, or $null when absent (StrictMode-safe).
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($null -eq $p) { return $null }
    return $p.Value
}

function Get-NotDoneAction {
    # Log label for a removal that did not happen: 'would-<verb>' under -WhatIf, 'declined' otherwise.
    param([string]$Verb)
    if ($WhatIfPreference) { return "would-$Verb" }
    return 'declined'
}

function ConvertTo-NormalGuid {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) { return '' }
    return $Value.Trim().Trim('{', '}').ToLowerInvariant()
}

function Get-WebConnection {
    # Sign-in only (not a write). One connection per web URL, refused outside the seed site.
    param([string]$WebUrl)
    $key = $WebUrl.TrimEnd('/').ToLowerInvariant()
    if (-not (Test-UrlUnder -Url $key -Root $SiteUrl)) {
        throw "SAFETY STOP: $WebUrl is not inside the seed site $SiteUrl."
    }
    if (-not $script:WebConnections.ContainsKey($key)) {
        $conn = Connect-PnPOnline -Url $WebUrl.TrimEnd('/') -Interactive -ClientId $ClientId -ReturnConnection
        Assert-SeedTarget -Connection $conn
        $script:WebConnections[$key] = $conn
    }
    return $script:WebConnections[$key]
}

function ConvertTo-UtcSecond {
    # Read-only. Formats a time as UTC ISO-8601 to the second ('yyyy-MM-ddTHH:mm:ssZ', the form the
    # rollback manifest stores), or returns $null when the value is missing or cannot be read.
    # Accepts a DateTime (PnP field values; ConvertFrom-Json may also turn ISO strings into DateTime),
    # a DateTimeOffset or a string. A DateTime of Kind Unspecified is taken as UTC (SharePoint sends UTC).
    param($Value)
    if ($null -eq $Value) { return $null }
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $fmt = 'yyyy-MM-ddTHH:mm:ssZ'
    if ($Value -is [datetime]) {
        $dt = [datetime]$Value
        if ($dt.Kind -eq [DateTimeKind]::Unspecified) { $dt = [datetime]::SpecifyKind($dt, [DateTimeKind]::Utc) }
        return $dt.ToUniversalTime().ToString($fmt, $inv)
    }
    if ($Value -is [DateTimeOffset]) {
        return ([DateTimeOffset]$Value).UtcDateTime.ToString($fmt, $inv)
    }
    $text = "$Value".Trim()
    if ([string]::IsNullOrEmpty($text)) { return $null }
    $parsed = [DateTimeOffset]::MinValue
    $styles = [System.Globalization.DateTimeStyles]::AssumeUniversal
    if ([DateTimeOffset]::TryParse($text, $inv, $styles, [ref]$parsed)) {
        return $parsed.UtcDateTime.ToString($fmt, $inv)
    }
    return $null
}

function Get-FileState {
    # Read-only. Returns UniqueId, version label and the FILE's TimeLastModified (UTC ISO-8601 to the
    # second, or $null when it cannot be read), or $null when the file does not exist.
    # Modified is the file's TimeLastModified, not the list item's Modified field: the rollback manifest
    # stores TimeLastModified (LiveWriteProvider), and a metadata-only change moves only the item field.
    param($Connection, [string]$ServerRelativeUrl)
    try {
        $item = Get-PnPFile -Url $ServerRelativeUrl -AsListItem -ThrowExceptionIfFileNotFound -Connection $Connection -ErrorAction Stop
    }
    catch {
        if ($_.Exception.Message -match 'not found|does not exist|404|cannot find') {
            return $null
        }
        throw
    }
    if ($null -eq $item) { return $null }
    # Any failure here (not loaded, not returned) leaves $modified as $null, so the caller lists the
    # page as 'manual'; it never makes a page look unmodified.
    $modified = $null
    try {
        # No -ThrowExceptionIfFileNotFound here: live, that switch without -AsListItem made the call fail, so
        # every page read as 'modified time cannot be read' (L-17a re-run, 2026-12-08). The file exists (read above).
        $file = Get-PnPFile -Url $ServerRelativeUrl -Connection $Connection -ErrorAction Stop
        if ($null -ne $file) {
            $null = Get-PnPProperty -ClientObject $file -Property TimeLastModified -Connection $Connection
            $modified = ConvertTo-UtcSecond $file.TimeLastModified
        }
    }
    catch {
        if (Test-SafetyStop $_) { throw }
        $modified = $null
    }
    return [pscustomobject]@{
        UniqueId = ConvertTo-NormalGuid "$($item.FieldValues['UniqueId'])"
        Version = "$($item.FieldValues['_UIVersionString'])"
        Modified = $modified
    }
}

function Get-WebUrlFor {
    # The web that holds a server-relative path, from the manifest entry or the site itself.
    param($Entry)
    $w = "$(Get-Prop $Entry 'WebUrl')"
    if ([string]::IsNullOrWhiteSpace($w)) { $w = "$(Get-Prop $Entry 'webUrl')" }
    if ([string]::IsNullOrWhiteSpace($w)) { $w = $SiteUrl }
    return $w.TrimEnd('/')
}

# ---------------------------------------------------------------------------------------------
# Pre-flight checks (local only, no tenant access)
# ---------------------------------------------------------------------------------------------
if ($SiteName -ieq 'SharePointSearchDirectoryAgent' -or $SiteName.IndexOf('SharePointSearchDirectoryAgent', [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    throw "Refused: '$SiteName' is or contains the protected site name 'SharePointSearchDirectoryAgent'."
}
foreach ($protected in $ProtectedSiteNames) {
    if ($SiteName.IndexOf($protected, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        throw "Refused: '$SiteName' matches the protected site name '$protected'."
    }
}

if ($null -eq $ManifestPath -or $ManifestPath.Count -eq 0) {
    throw 'Refused: -ManifestPath is required. This script only removes objects listed in a seed manifest.'
}

$seedItems = [System.Collections.Generic.List[object]]::new()
foreach ($path in $ManifestPath) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Refused: seed manifest not found: $path"
    }
    $m = Get-Content -LiteralPath $path -Raw -Encoding utf8 | ConvertFrom-Json
    if ("$(Get-Prop $m 'schema')" -ne $SeedManifestSchema -or "$(Get-Prop $m 'manifestVersion')" -ne '2') {
        throw "Refused: $path is not a version 2 seed manifest ($SeedManifestSchema). Round 1 manifests cannot drive a reset; delete a Round 1 seed site as a whole (LIVE-RUN-COMMANDS L-9c)."
    }
    if ("$(Get-Prop $m 'script')" -ne 'scripts/SEED-TEST-SITE.ps1') {
        throw "Refused: $path was not written by scripts/SEED-TEST-SITE.ps1."
    }
    if (-not "$(Get-Prop $m 'siteUrl')".TrimEnd('/').Equals($SiteUrl, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refused: $path is for $(Get-Prop $m 'siteUrl'), not for $SiteUrl."
    }
    if ((Get-Prop $m 'siteCreatedBySeed') -ne $true) {
        throw "Refused: $path does not record that the site was created by the seed script."
    }
    $runId = "$(Get-Prop $m 'seedRunId')"
    if ([string]::IsNullOrWhiteSpace($runId)) {
        throw "Refused: $path has no seedRunId."
    }
    foreach ($item in @(Get-Prop $m 'items')) {
        if ($null -eq $item) { continue }
        if ("$(Get-Prop $item 'SeedRunId')" -ne $runId) { continue }
        $seedItems.Add($item)
    }
}

$rollbackEntries = [System.Collections.Generic.List[object]]::new()
foreach ($path in $RollbackManifestPath) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Refused: rollback manifest not found: $path"
    }
    $rm = Get-Content -LiteralPath $path -Raw -Encoding utf8 | ConvertFrom-Json
    if ("$(Get-Prop $rm 'schema')" -ne $RollbackManifestSchema) {
        throw "Refused: $path is not a rollback manifest ($RollbackManifestSchema)."
    }
    foreach ($e in @(Get-Prop $rm 'entries')) {
        if ($null -ne $e) { $rollbackEntries.Add($e) }
    }
}

$removable = @('homePage', 'navigationNode', 'file', 'listItem', 'list', 'web')
$plan = @($seedItems | Where-Object {
        $status = "$(Get-Prop $_ 'Status')"
        ($status.StartsWith('Created') -or $status.StartsWith('Set')) -and ((Get-Prop $_ 'ObjectType') -in $removable)
    })
$kept = @($seedItems | Where-Object { $plan -notcontains $_ })

if ([string]::IsNullOrWhiteSpace($LogPath)) {
    $LogPath = Join-Path (Split-Path -Parent (Resolve-Path -LiteralPath $ManifestPath[0]).Path) ("reset-log-$SiteName-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.local.csv')
}

$pnp = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending | Select-Object -First 1
if ($null -eq $pnp -or $pnp.Version.Major -lt 2) {
    throw 'PnP.PowerShell 2.x or 3.x is required. Run: Install-Module PnP.PowerShell -Scope CurrentUser'
}
Import-Module PnP.PowerShell -MinimumVersion 2.0.0

Write-Host ''
Write-Host 'WRITE SCRIPT - moves seed content on the SEED site to the recycle bin. The site itself is never deleted.' -ForegroundColor Yellow
Write-Host "Seed site        : $SiteUrl"
Write-Host "Seed manifests   : $($ManifestPath -join ', ')"
Write-Host "Seed objects     : $($plan.Count) to check and remove, $($kept.Count) kept or not removable"
Write-Host "Rollback entries : $($rollbackEntries.Count)$(if ($IncludeModified) { ' (including modified)' } else { '' })"
Write-Host "Subsites         : $(if ($IncludeSubsites) { 'removed when created by the seed run' } else { 'kept (-IncludeSubsites not given)' })"
Write-Host "Log              : $LogPath"
Write-Host ''

# Typed confirmation (always, except -WhatIf).
if (-not $WhatIfPreference) {
    $typed = Read-Host "Type the seed site name ($SiteName) to confirm removing seed content from it"
    if ($typed -cne $SiteName) {
        throw 'Confirmation did not match. Nothing was changed.'
    }
}

# ---------------------------------------------------------------------------------------------
# Seed marker check (read-only)
# ---------------------------------------------------------------------------------------------
$siteConn = Get-WebConnection -WebUrl $SiteUrl
$web = Get-PnPWeb -Includes Title, Description -Connection $siteConn
if ("$($web.Description)".IndexOf($SeedMarker, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
    throw "Refused: $SiteUrl does not carry the seed marker ('$SeedMarker' in the site description), so it was not created by SEED-TEST-SITE.ps1. Nothing was changed."
}

foreach ($k in $kept) {
    Add-LogRow -Source 'seed' -Step "$(Get-Prop $k 'Step')" -ObjectType "$(Get-Prop $k 'ObjectType')" -Url "$(Get-Prop $k 'Url')" -Action 'kept' -Reason "Not removed by this script (status: $(Get-Prop $k 'Status'))"
}

$subsitePathsToRemove = @()
if ($IncludeSubsites) {
    $subsitePathsToRemove = @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'web' } | ForEach-Object { "$(Get-Prop $_ 'ServerRelativeUrl')" })
}

try {
    # -----------------------------------------------------------------------------------------
    # 1. Welcome page (restore the previous one when it is still the seed page)
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'homePage' })) {
        $previous = "$(Get-Prop $e 'PreviousHomePage')"
        $seeded = "$(Get-Prop $e 'NewHomePage')"
        $current = "$(Get-PnPHomePage -Connection $siteConn)"
        if ([string]::IsNullOrWhiteSpace($previous) -or -not $current.Equals($seeded, [StringComparison]::OrdinalIgnoreCase)) {
            Add-LogRow -Source 'seed' -Step 'S14' -ObjectType 'homePage' -Url $SiteUrl -Action 'manual' -Reason "Welcome page is now '$current' (seed set '$seeded'); left as it is"
            continue
        }
        if ($PSCmdlet.ShouldProcess($SiteUrl, "Restore the seed site welcome page to '$previous'")) {
            Assert-SeedTarget -Connection $siteConn
            Set-PnPHomePage -RootFolderRelativeUrl $previous -Connection $siteConn
            Add-LogRow -Source 'seed' -Step 'S14' -ObjectType 'homePage' -Url $SiteUrl -Action 'restored' -Reason "Welcome page set back to '$previous'"
        }
        else {
            Add-LogRow -Source 'seed' -Step 'S14' -ObjectType 'homePage' -Url $SiteUrl -Action (Get-NotDoneAction 'restore') -Reason "Welcome page would be set back to '$previous'"
        }
    }

    # -----------------------------------------------------------------------------------------
    # 2. Navigation nodes
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'navigationNode' })) {
        $nodeId = Get-Prop $e 'NavigationNodeId'
        $title = "$(Get-Prop $e 'NavigationTitle')"
        if ($null -eq $nodeId) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'navigationNode' -Url $SiteUrl -Action 'manual' -Reason 'No node id recorded'
            continue
        }
        $node = $null
        try {
            $node = Get-PnPNavigationNode -Id ([int]$nodeId) -Connection $siteConn -ErrorAction Stop
        }
        catch {
            $node = $null
        }
        if ($null -eq $node) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'navigationNode' -Url $SiteUrl -Action 'already-gone' -Reason "Node $nodeId not found"
            continue
        }
        if ("$($node.Title)" -ne $title) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'navigationNode' -Url $SiteUrl -Action 'manual' -Reason "Node $nodeId is now titled '$($node.Title)', not '$title'; left as it is"
            continue
        }
        if ($PSCmdlet.ShouldProcess("$SiteUrl (Quick Launch node $nodeId '$title')", 'Remove navigation node created by the seed run')) {
            Assert-SeedTarget -Connection $siteConn
            Remove-PnPNavigationNode -Identity ([int]$nodeId) -Force -Connection $siteConn
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'navigationNode' -Url $SiteUrl -Action 'removed' -Reason "Node $nodeId '$title'"
        }
        else {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'navigationNode' -Url $SiteUrl -Action (Get-NotDoneAction 'remove') -Reason "Node $nodeId '$title'"
        }
    }

    # -----------------------------------------------------------------------------------------
    # 3. Files created by the seed run (recycle bin), only when the UniqueId still matches
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'file' })) {
        $srv = "$(Get-Prop $e 'ServerRelativeUrl')"
        $step = "$(Get-Prop $e 'Step')"
        $url = "$(Get-Prop $e 'Url')"
        $expectedId = ConvertTo-NormalGuid "$(Get-Prop $e 'UniqueId')"
        if (-not (Test-UrlUnder -Url $srv -Root $SiteServerRelativeUrl)) {
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'refused' -Reason 'Path is outside the seed site'
            continue
        }
        if ([string]::IsNullOrEmpty($expectedId)) {
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'manual' -Reason 'No UniqueId recorded; not removed'
            continue
        }
        try {
            $conn = Get-WebConnection -WebUrl (Get-WebUrlFor $e)
            $state = Get-FileState -Connection $conn -ServerRelativeUrl $srv
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'failed' -Reason "Could not read: $($_.Exception.Message)"
            continue
        }
        if ($null -eq $state) {
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'already-gone' -Reason 'File not found'
            continue
        }
        if ($state.UniqueId -ne $expectedId) {
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'manual' -Reason "UniqueId differs ($($state.UniqueId)); not the file the seed run created"
            continue
        }
        if ($PSCmdlet.ShouldProcess($url, 'Move seed file to the recycle bin')) {
            Assert-SeedTarget -Connection $conn -ServerRelativeUrl $srv
            try {
                Remove-PnPFile -ServerRelativeUrl $srv -Recycle -Force -Connection $conn
                Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'recycled' -Reason 'UniqueId matched'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action 'failed' -Reason $_.Exception.Message
            }
        }
        else {
            Add-LogRow -Source 'seed' -Step $step -ObjectType 'file' -Url $url -Action (Get-NotDoneAction 'recycle') -Reason 'UniqueId matched'
        }
    }

    # -----------------------------------------------------------------------------------------
    # 4. Pages created by the Convert module (rollback manifest), recycle bin, only if unmodified
    # -----------------------------------------------------------------------------------------
    foreach ($e in $rollbackEntries) {
        $srv = "$(Get-Prop $e 'serverRelativeUrl')"
        $url = "$(Get-Prop $e 'url')"
        if ([string]::IsNullOrWhiteSpace($url)) { $url = $srv }
        $expectedId = ConvertTo-NormalGuid "$(Get-Prop $e 'uniqueId')"
        $expectedVersion = "$(Get-Prop $e 'version')"
        # Raw value, not "$(...)": ConvertFrom-Json may have made it a DateTime, and string
        # interpolation would format that with the current culture.
        $expectedModified = ConvertTo-UtcSecond (Get-Prop $e 'modifiedAt')
        if ([string]::IsNullOrWhiteSpace($srv) -or -not (Test-UrlUnder -Url $srv -Root $SiteServerRelativeUrl)) {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'refused' -Reason 'Entry is not inside the seed site'
            continue
        }
        if ([string]::IsNullOrEmpty($expectedId)) {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'manual' -Reason 'No uniqueId in the entry'
            continue
        }
        try {
            $conn = Get-WebConnection -WebUrl (Get-WebUrlFor $e)
            $state = Get-FileState -Connection $conn -ServerRelativeUrl $srv
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'failed' -Reason "Could not read: $($_.Exception.Message)"
            continue
        }
        if ($null -eq $state) {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'already-gone' -Reason 'File not found'
            continue
        }
        if ($state.UniqueId -ne $expectedId) {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'manual' -Reason 'UniqueId differs; not the page the run created'
            continue
        }
        # Same rule as the web part's rollback (src/engine/write/rollback/executor.ts): a change in
        # version OR Modified time, or a value that cannot be read, means a person may have edited it.
        # In a library that keeps only major versions a draft save changes Modified, not the version.
        $changes = [System.Collections.Generic.List[string]]::new()
        if ([string]::IsNullOrWhiteSpace($state.Version) -or [string]::IsNullOrWhiteSpace($expectedVersion)) {
            $changes.Add("version cannot be read (now '$($state.Version)', manifest '$expectedVersion')")
        }
        elseif ($state.Version -ne $expectedVersion) {
            $changes.Add("version changed (now $($state.Version), manifest $expectedVersion)")
        }
        if ($null -eq $state.Modified -or $null -eq $expectedModified) {
            $changes.Add("modified time cannot be read (now '$($state.Modified)', manifest '$expectedModified')")
        }
        elseif ($state.Modified -ne $expectedModified) {
            $changes.Add("modified time changed (now $($state.Modified), manifest $expectedModified)")
        }
        $isModified = $changes.Count -gt 0
        if ($isModified -and -not $IncludeModified) {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'manual' -Reason "Modified since the run: $($changes -join '; '); use -IncludeModified only after checking it"
            continue
        }
        $matchReason = "UniqueId matched; version $($state.Version); modified $($state.Modified)"
        if ($isModified) { $matchReason = "UniqueId matched; -IncludeModified given: $($changes -join '; ')" }
        if ($PSCmdlet.ShouldProcess($url, 'Move page created by the Convert module to the recycle bin')) {
            Assert-SeedTarget -Connection $conn -ServerRelativeUrl $srv
            try {
                Remove-PnPFile -ServerRelativeUrl $srv -Recycle -Force -Connection $conn
                Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'recycled' -Reason $matchReason
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action 'failed' -Reason $_.Exception.Message
            }
        }
        else {
            Add-LogRow -Source 'rollback' -Step 'Convert' -ObjectType 'file' -Url $url -Action (Get-NotDoneAction 'recycle') -Reason $matchReason
        }
    }

    # -----------------------------------------------------------------------------------------
    # 5. List items (blog post), unless their subsite is being removed
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'listItem' })) {
        $webUrl = Get-WebUrlFor $e
        $webPath = ([uri]$webUrl).AbsolutePath.TrimEnd('/')
        $listTitle = "$(Get-Prop $e 'ListTitle')"
        $itemId = Get-Prop $e 'ListItemId'
        $url = "$(Get-Prop $e 'Url')"
        if ($subsitePathsToRemove -contains $webPath) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action 'skipped' -Reason 'Removed with its subsite'
            continue
        }
        if ($null -eq $itemId -or [string]::IsNullOrWhiteSpace($listTitle)) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action 'manual' -Reason 'No list or item id recorded'
            continue
        }
        try {
            $conn = Get-WebConnection -WebUrl $webUrl
            $li = Get-PnPListItem -List $listTitle -Id ([int]$itemId) -Connection $conn -ErrorAction Stop
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action 'already-gone' -Reason "Item $itemId not found: $($_.Exception.Message)"
            continue
        }
        if ($null -eq $li) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action 'already-gone' -Reason "Item $itemId not found"
            continue
        }
        if ($PSCmdlet.ShouldProcess("$url (item $itemId)", 'Move seed list item to the recycle bin')) {
            Assert-SeedTarget -Connection $conn
            Remove-PnPListItem -List $listTitle -Identity ([int]$itemId) -Recycle -Force -Connection $conn
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action 'recycled' -Reason "Item $itemId"
        }
        else {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'listItem' -Url $url -Action (Get-NotDoneAction 'recycle') -Reason "Item $itemId"
        }
    }

    # -----------------------------------------------------------------------------------------
    # 6. Lists (SeedTasks), only when the list id matches
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'list' })) {
        $listTitle = "$(Get-Prop $e 'ListTitle')"
        $expectedListId = ConvertTo-NormalGuid "$(Get-Prop $e 'ListId')"
        $url = "$(Get-Prop $e 'Url')"
        if ([string]::IsNullOrEmpty($expectedListId)) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'list' -Url $url -Action 'manual' -Reason 'No list id recorded'
            continue
        }
        $conn = Get-WebConnection -WebUrl (Get-WebUrlFor $e)
        $list = Get-PnPList -Identity $listTitle -Connection $conn -ErrorAction SilentlyContinue
        if ($null -eq $list) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'list' -Url $url -Action 'already-gone' -Reason "List '$listTitle' not found"
            continue
        }
        if ((ConvertTo-NormalGuid "$($list.Id)") -ne $expectedListId) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'list' -Url $url -Action 'manual' -Reason 'List id differs; not the list the seed run created'
            continue
        }
        if ($PSCmdlet.ShouldProcess($url, "Move seed list '$listTitle' to the recycle bin")) {
            Assert-SeedTarget -Connection $conn
            Remove-PnPList -Identity $list.Id -Recycle -Force -Connection $conn
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'list' -Url $url -Action 'recycled' -Reason 'List id matched'
        }
        else {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'list' -Url $url -Action (Get-NotDoneAction 'recycle') -Reason 'List id matched'
        }
    }

    # -----------------------------------------------------------------------------------------
    # 7. Subsites created by the seed run (only with -IncludeSubsites)
    # -----------------------------------------------------------------------------------------
    foreach ($e in @($plan | Where-Object { (Get-Prop $_ 'ObjectType') -eq 'web' })) {
        $srv = "$(Get-Prop $e 'ServerRelativeUrl')"
        $url = "$(Get-Prop $e 'Url')"
        $expectedWebId = ConvertTo-NormalGuid "$(Get-Prop $e 'WebId')"
        if (-not $IncludeSubsites) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action 'kept' -Reason '-IncludeSubsites not given'
            continue
        }
        if ([string]::IsNullOrEmpty($expectedWebId) -or -not (Test-UrlUnder -Url $srv -Root $SiteServerRelativeUrl) -or $srv.TrimEnd('/') -ieq $SiteServerRelativeUrl) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action 'manual' -Reason 'No subsite id recorded, or not a subsite of the seed site'
            continue
        }
        $sub = Get-PnPSubWeb -Includes ServerRelativeUrl -Connection $siteConn | Where-Object { (ConvertTo-NormalGuid "$($_.Id)") -eq $expectedWebId }
        if ($null -eq $sub) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action 'already-gone' -Reason 'Subsite not found'
            continue
        }
        if (-not "$($sub.ServerRelativeUrl)".TrimEnd('/').Equals($srv.TrimEnd('/'), [StringComparison]::OrdinalIgnoreCase)) {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action 'manual' -Reason "Subsite id found at $($sub.ServerRelativeUrl); left as it is"
            continue
        }
        if ($PSCmdlet.ShouldProcess($url, 'Remove subsite created by the seed run (site collection recycle bin, UNVERIFIED)')) {
            Assert-SeedTarget -Connection $siteConn -ServerRelativeUrl $srv
            Remove-PnPWeb -Identity $sub.Id -Force -Connection $siteConn
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action 'removed' -Reason 'Subsite id and URL matched'
        }
        else {
            Add-LogRow -Source 'seed' -Step "$(Get-Prop $e 'Step')" -ObjectType 'web' -Url $url -Action (Get-NotDoneAction 'remove') -Reason 'Subsite id and URL matched'
        }
    }
}
finally {
    # Local CSV log - written also under -WhatIf (it records what would happen) and after a failure.
    $script:Log | Export-Csv -LiteralPath $LogPath -NoTypeInformation -Encoding utf8 -WhatIf:$false
    Write-Host ''
    Write-Host 'Summary' -ForegroundColor Cyan
    $script:Log | Group-Object Action | Select-Object @{ n = 'Action'; e = { $_.Name } }, Count | Format-Table -AutoSize | Out-Host
    $script:Log | Where-Object { $_.Action -in @('manual', 'failed', 'refused') } | Select-Object Source, Step, Url, Action, Reason | Format-Table -AutoSize -Wrap | Out-Host
    Write-Host "Log written: $LogPath (keep it outside the repository)"
    Write-Host 'The seed site itself was not deleted. To delete it, see LIVE-RUN-COMMANDS.txt L-9c (manual).'
}
