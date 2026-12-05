<#
.SYNOPSIS
    WRITE SCRIPT - creates a NEW site collection and content. Never run against an existing site.

.DESCRIPTION
    ##########################################################################################
    #  WRITE SCRIPT - creates a NEW site collection and content.                              #
    #  Never run against an existing site.                                                    #
    #                                                                                         #
    #  This script creates ONE new classic team site (STS#0) at                               #
    #      https://<TenantName>.sharepoint.com/sites/<SiteName>                               #
    #  and seeds it with the classic test content listed in SEED-SPEC.md (S1-S9), so the      #
    #  Classic to HTML Pages scanner can be checked against known expectations.               #
    #  It refuses to run if that site already exists, and every write it makes is checked to #
    #  target only the new site or its subsites.                                              #
    ##########################################################################################

    What it does (each item maps to SEED-SPEC.md):
      Site   New-PnPTenantSite -Template STS#0 (classic team site), English (1033).
      Script Custom script is allowed on the NEW site only (Set-PnPTenantSite -Identity <new site>
             -DenyAddAndCustomizePages:$false). Microsoft resets this to "not allowed" within
             24 hours (FINDINGS F-04), so all seeding must finish inside that window; the script
             checks the elapsed time before every script-dependent step.
      S9     List SeedTasks with a Status choice column and 3 items.
      S1     Wiki page /SitePages/Seed-Wiki.aspx with text, an image and a link.
      S2     Web part page /Shared Documents/Seed-WebPartPage.aspx with an XsltListViewWebPart of
             SeedTasks. Method: upload a standard web part page .aspx (seed-content/s2-webpartpage.aspx,
             meta:progid="SharePoint.WebPartPage.Document", one zone "Main") with Add-PnPFile -Content,
             then Add-PnPWebPartToWebPartPage -Xml (seed-content/s2-xsltlistview.webpart) into zone
             "Main". Uploading .aspx needs custom script allowed, which is why it follows the
             custom script step.
      S3     Publishing: site feature SharePoint Server Publishing Infrastructure
             (f6924d36-2fa8-4f0b-b16d-06b7250180fa), subsite /publishing (CMSPUBLISHING#0) and
             page Pages/Seed-Publishing.aspx (layout ArticleLeft). REFUSED on or after 2027-03-01
             (publishing creation and activation are blocked from that date, FINDINGS F-01); use
             -SkipPublishing then.
      S4     Blog subsite /blog (BLOG#0) and one post "Seed blog post" in the Posts list.
      S5     Wiki page /SitePages/Seed-ScriptStatic.aspx with a Script Editor web part (static HTML/JS).
      S6     Wiki page /SitePages/Seed-ScriptRest.aspx with a Script Editor web part that calls
             fetch("/sites/<SiteName>/_api/web/lists/getbytitle('SeedTasks')/items").
      S7     /SiteAssets/seed-cewp.html (loads jQuery from code.jquery.com) and wiki page
             /SitePages/Seed-CEWP.aspx with a Content Editor web part whose ContentLink points to it.
      S8     Uploads seed-clean.html, seed-external.html and seed-chart.html to Site Pages, ONLY if
             the HTML pages feature (b35f1374-dbc0-454a-973c-2a0ab62d5afa, web scope) is active on
             the new site; otherwise it is skipped with a warning (FINDINGS F-02). Uploading .html
             into Site Pages also needs "Allow HTML files" on the Site Pages library (File types);
             if an upload is refused, the script warns and carries on.
      End    Custom script is set back to "not allowed" on the new site (Set-PnPTenantSite
             -DenyAddAndCustomizePages) unless -LeaveCustomScriptEnabled is given. This also runs
             if a step fails. The seeded script web parts stay on the pages; they simply can no
             longer be edited, which is the realistic future state.
      Output A summary table of created items and a JSON manifest
             (seed-manifest-<SiteName>-<timestamp>.local.json, git-ignored by *.local.json) in the
             current folder. A clean-up command is printed but never executed.

    Safety rules built in:
      - Refuses a SiteName equal to or containing 'SharePointSearchDirectoryAgent' (case-insensitive)
        or any name in $ProtectedSiteNames.
      - Refuses if the site already exists (Get-PnPTenantSite), so it only ever seeds a site it
        created in this run.
      - Every write is wrapped in  if ($PSCmdlet.ShouldProcess(<target>, <action>)) { ... }  and the
        first statement in each such block is Assert-TargetSite (the connection URL must start with
        the new site URL) or Assert-AdminTarget (admin connection and -Identity equal to the new
        site URL). tests/scripts/seedScript.test.ts checks this statically.
      - Every PnP cmdlet is given an explicit -Connection, so there is no reliance on "the current
        connection".
      - No tenant name is stored in this file; it is built only from -TenantName.

    Confirmation behaviour:
      - -WhatIf: signs in to the admin centre and runs the read-only pre-checks (protected names,
        site does not exist), then prints "What if: ..." for every write. Nothing is created and no
        local file is written.
      - Normal run: you must type the site name to confirm. Because ConfirmImpact is High,
        PowerShell then also asks before each write; answer [A] Yes to All once you are happy.
      - -Confirm:$false: skips both the typed confirmation and the per-write prompts (use only
        after a -WhatIf run).

    Time zone: New-PnPTenantSite requires an Int32 time zone id. Default 76 =
    "(UTC+10:00) Canberra, Melbourne, Sydney" (PnP.Framework Enums/TimeZone.cs,
    UTCPLUS1000_CANBERRA_MELBOURNE_SYDNEY = 76; Brisbane is 18). List ids with:
        Get-PnPTimeZoneId                 # all
        Get-PnPTimeZoneId -Match Sydney   # filtered

    Requirements: PowerShell 7.4+, PnP.PowerShell 2.x or 3.x, your own Entra ID app registration for
    interactive sign-in (-ClientId; required since 9 September 2024, see
    Register-PnPEntraIDAppForInteractiveLogin), SharePoint Administrator role (site creation and the
    custom script setting).

    CMDLET VERIFICATION (read 2026-12-04 from
    https://raw.githubusercontent.com/pnp/powershell/dev/documentation/<Cmdlet>.md):
      Connect-PnPOnline -Url -Interactive -ClientId -ReturnConnection ............ verified
      Get-PnPTenantSite -Identity -Connection ................................... verified
      Get-PnPTenantDeletedSite -Identity -Connection ............................ verified
      New-PnPTenantSite -Title -Url -Owner -Lcid -Template -TimeZone(Int32, required) -Wait ... verified
      Set-PnPTenantSite -Identity -DenyAddAndCustomizePages[:$false] -Wait ....... verified (doc example 5)
        (Set-PnPSite -Identity -NoScriptSite:$false is the documented alternative; not used, the
         admin-connection form keeps the target explicit.)
      New-PnPList -Title -Template(GenericList|DocumentLibrary) -Url -OnQuickLaunch ... verified
      Add-PnPField -List -DisplayName -InternalName -Type Choice -Choices(String[]) -AddToDefaultView ... verified
      Add-PnPListItem -List -Values ............................................. verified
      Get-PnPList -Identity ..................................................... verified
      Add-PnPWikiPage -ServerRelativePageUrl -Content | -Layout(OneColumn,...) ... verified
      Add-PnPFile -Folder -FileName -Content .................................... verified
      Add-PnPWebPartToWebPartPage -ServerRelativePageUrl -Xml -ZoneId -ZoneIndex . verified
      Add-PnPWebPartToWikiPage -ServerRelativePageUrl -Xml -Row -Column .......... verified
      Enable-PnPFeature -Identity(Guid) -Scope(Web|Site) -Force .................. verified
      Get-PnPFeature -Identity -Scope ........................................... verified
      New-PnPWeb -Title -Url -Template -Locale .................................. verified
      Add-PnPPublishingPage -PageName -PageTemplateName(no .aspx) -Title -Publish . verified
      Remove-PnPTenantSite -Url (printed only, never executed) ................... verified
      Get-PnPTimeZoneId -Match (documentation only) .............................. verified
      PnPConnection.Url property ................................................ verified (src/Commands/Base/PnPConnection.cs)
    UNVERIFIED (not run; no tenant was contacted when this script was written):
      - Web part XML shapes (XsltListViewWebPart with ListUrl/ListName/ListId, ScriptEditorWebPart
        Content property, ContentEditorWebPart v2 ContentLink) are the well-known SharePoint formats.
      - That the uploaded .aspx gets HTML_x0020_File_x0020_Type = SharePoint.WebPartPage.Document.
      - That STS#0 and BLOG#0 can still be created on the tenant; failures are reported per step.
      - Not-found error text of Get-PnPTenantSite (see Test-SiteExists; any other error stops the run).
      - Whether .html uploads to Site Pages succeed with custom script allowed but "Allow HTML files" off.

.PARAMETER TenantName
    Tenant short name, as in https://<TenantName>.sharepoint.com (lower case letters, digits, hyphen).
.PARAMETER SiteName
    Name of the NEW site under /sites/ (3-50 letters, digits or hyphens). Must not exist yet.
.PARAMETER Owner
    UPN of the site collection owner, for example admin@contoso.onmicrosoft.com.
.PARAMETER ClientId
    Application (client) id of your Entra ID app registration for PnP interactive sign-in.
.PARAMETER TimeZone
    SharePoint time zone id (Int32). Default 76 (Canberra, Melbourne, Sydney). See Get-PnPTimeZoneId.
.PARAMETER SkipPublishing
    Skip S3. Required on or after 2027-03-01.
.PARAMETER SkipBlog
    Skip S4.
.PARAMETER LeaveCustomScriptEnabled
    Do not set custom script back to "not allowed" at the end (Microsoft still resets it within 24 hours).

.EXAMPLE
    ./scripts/SEED-TEST-SITE.ps1 -TenantName contoso -SiteName ClassicSeed01 -Owner admin@contoso.onmicrosoft.com -ClientId 00000000-0000-0000-0000-000000000000 -WhatIf

.EXAMPLE
    ./scripts/SEED-TEST-SITE.ps1 -TenantName contoso -SiteName ClassicSeed01 -Owner admin@contoso.onmicrosoft.com -ClientId 00000000-0000-0000-0000-000000000000

.NOTES
    Clean-up (WRITE, deletes the whole seed site; NOT executed by this script):
        # Connect-PnPOnline -Url "https://<TenantName>-admin.sharepoint.com" -Interactive -ClientId <ClientId>
        # Remove-PnPTenantSite -Url "https://<TenantName>.sharepoint.com/sites/<SiteName>"
#>
#Requires -Version 7.4
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-z0-9-]+$', Options = 'None')]
    [string]$TenantName,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9-]{3,50}$')]
    [string]$SiteName,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[^@\s]+@[^@\s]+\.[^@\s]+$')]
    [string]$Owner,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string]$ClientId,

    [ValidateRange(0, 200)]
    [int]$TimeZone = 76,

    [switch]$SkipPublishing,

    [switch]$SkipBlog,

    [switch]$LeaveCustomScriptEnabled
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------------------------
# Constants (no tenant names here - everything is derived from -TenantName and -SiteName)
# ---------------------------------------------------------------------------------------------
# Sites this script must never touch. Matching is case-insensitive and also catches names that
# CONTAIN an entry. Add further names here if needed.
$ProtectedSiteNames = @('SharePointSearchDirectoryAgent')

$PublishingCutoff = [datetime]::ParseExact('2027-03-01', 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
$PublishingInfrastructureFeatureId = 'f6924d36-2fa8-4f0b-b16d-06b7250180fa'
$HtmlPagesFeatureId = 'b35f1374-dbc0-454a-973c-2a0ab62d5afa'
$CustomScriptWindowHours = 23   # Microsoft resets custom script within 24 hours (FINDINGS F-04)
$Lcid = 1033                    # English, so list titles such as "Posts" are predictable

$SiteServerRelativeUrl = "/sites/$SiteName"
$SiteUrl = "https://$TenantName.sharepoint.com$SiteServerRelativeUrl"
$AdminUrl = "https://$TenantName-admin.sharepoint.com"
$ContentDir = Join-Path $PSScriptRoot 'seed-content'

$script:Created = [System.Collections.Generic.List[object]]::new()
$script:CustomScriptEnabledAt = $null

# ---------------------------------------------------------------------------------------------
# Read-only helpers
# ---------------------------------------------------------------------------------------------
function Test-UrlUnder {
    param([string]$Url, [string]$Root)
    $u = $Url.TrimEnd('/')
    $r = $Root.TrimEnd('/')
    return ($u.Equals($r, [StringComparison]::OrdinalIgnoreCase) -or $u.StartsWith($r + '/', [StringComparison]::OrdinalIgnoreCase))
}

function Assert-TargetSite {
    # SAFETY: the connection used for a write must point at the new site or one of its subsites.
    param($Connection)
    if ($null -eq $Connection -or [string]::IsNullOrEmpty($Connection.Url)) {
        throw 'SAFETY STOP: no connection to the new site.'
    }
    if (-not (Test-UrlUnder -Url $Connection.Url -Root $SiteUrl)) {
        throw "SAFETY STOP: the connection points at $($Connection.Url), which is not the new seed site $SiteUrl."
    }
}

function Assert-AdminTarget {
    # SAFETY: admin-centre writes must use the admin connection and name exactly the new site.
    param($Connection, [string]$Identity)
    if ($null -eq $Connection -or -not (Test-UrlUnder -Url $Connection.Url -Root $AdminUrl)) {
        throw 'SAFETY STOP: the admin connection is not the expected admin centre.'
    }
    if (-not $Identity.TrimEnd('/').Equals($SiteUrl, [StringComparison]::OrdinalIgnoreCase)) {
        throw "SAFETY STOP: the admin write targets $Identity, not the new seed site $SiteUrl."
    }
}

function Assert-CustomScriptWindow {
    if ($null -eq $script:CustomScriptEnabledAt) {
        throw 'SAFETY STOP: custom script was not allowed on the new site in this run, so script content cannot be seeded.'
    }
    $elapsed = (Get-Date) - $script:CustomScriptEnabledAt
    if ($elapsed.TotalHours -ge $CustomScriptWindowHours) {
        throw "SAFETY STOP: custom script was allowed $([int]$elapsed.TotalHours) hours ago; Microsoft resets it within 24 hours. Seeding stopped."
    }
}

function Assert-PublishingAllowed {
    if ((Get-Date) -ge $PublishingCutoff) {
        throw 'Publishing step refused: from 2027-03-01 Microsoft blocks creating classic publishing sites and activating the publishing feature (FINDINGS F-01). Re-run with -SkipPublishing.'
    }
}

function Get-SeedContent {
    param([string]$Name)
    return Get-Content -LiteralPath (Join-Path $ContentDir $Name) -Raw -Encoding utf8
}

function ConvertTo-XmlText {
    # Encodes HTML so it can sit inside an XML element (web part Content property).
    param([string]$Text)
    return [System.Security.SecurityElement]::Escape($Text)
}

function Add-CreatedItem {
    # In-memory record only (not a tenant write).
    param([string]$Step, [string]$Kind, [string]$Url, [string]$Status)
    $script:Created.Add([pscustomobject]@{ Step = $Step; Kind = $Kind; Url = $Url; Status = $Status })
}

function Test-SafetyStop {
    param($ErrorRecord)
    return ($ErrorRecord.Exception.Message -like 'SAFETY STOP*')
}

function Connect-SeedSite {
    # Sign-in only (not a write). Returns a connection object; never changes the current connection.
    param([string]$Url)
    $conn = Connect-PnPOnline -Url $Url -Interactive -ClientId $ClientId -ReturnConnection
    Assert-TargetSite -Connection $conn
    return $conn
}

function Test-SiteExists {
    # Read-only. Returns $true if the site collection exists. Unknown errors stop the run (fail closed).
    param($AdminConnection)
    try {
        $existing = Get-PnPTenantSite -Identity $SiteUrl -Connection $AdminConnection -ErrorAction Stop
        return ($null -ne $existing)
    }
    catch {
        if ($_.Exception.Message -match 'cannot get site|not found|does not exist|404') {
            return $false
        }
        throw "Could not confirm that $SiteUrl does not exist, so nothing was changed. Error: $($_.Exception.Message)"
    }
}

# ---------------------------------------------------------------------------------------------
# Pre-flight checks (no tenant access)
# ---------------------------------------------------------------------------------------------
if ($SiteName -ieq 'SharePointSearchDirectoryAgent' -or $SiteName.IndexOf('SharePointSearchDirectoryAgent', [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    throw "Refused: '$SiteName' is or contains the protected site name 'SharePointSearchDirectoryAgent'. This script only creates a new, dedicated seed site."
}
foreach ($protected in $ProtectedSiteNames) {
    if ($SiteName.IndexOf($protected, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        throw "Refused: '$SiteName' matches the protected site name '$protected'."
    }
}

if (-not $SkipPublishing -and (Get-Date) -ge $PublishingCutoff) {
    throw 'Refused before any change: from 2027-03-01 classic publishing sites cannot be created (FINDINGS F-01). Re-run with -SkipPublishing.'
}

$requiredFiles = @(
    's1-wiki-content.html', 's2-webpartpage.aspx', 's2-xsltlistview.webpart', 's4-blog-post-body.html',
    'scripteditor.webpart', 's5-script-static.html', 's6-script-rest.html', 's7-cewp.dwp', 's7-seed-cewp.html',
    'seed-clean.html', 'seed-external.html', 'seed-chart.html'
)
foreach ($f in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $ContentDir $f))) {
        throw "Seed content file missing: $(Join-Path $ContentDir $f)"
    }
}

$pnp = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending | Select-Object -First 1
if ($null -eq $pnp) {
    throw 'PnP.PowerShell is not installed. Run: Install-Module PnP.PowerShell -Scope CurrentUser'
}
if ($pnp.Version.Major -lt 2) {
    throw "PnP.PowerShell $($pnp.Version) found; version 2.x or 3.x is required."
}
Import-Module PnP.PowerShell -MinimumVersion 2.0.0

Write-Host ''
Write-Host 'WRITE SCRIPT - creates a NEW site collection and content. Never run against an existing site.' -ForegroundColor Yellow
Write-Host "New site : $SiteUrl"
Write-Host "Owner    : $Owner"
Write-Host "TimeZone : $TimeZone"
Write-Host "Steps    : S9 S1 S2 $(if ($SkipPublishing) { '(S3 skipped)' } else { 'S3' }) $(if ($SkipBlog) { '(S4 skipped)' } else { 'S4' }) S5 S6 S7 S8"
Write-Host ''

# Typed confirmation, unless -WhatIf or an explicit -Confirm:$false.
$confirmDisabled = $PSBoundParameters.ContainsKey('Confirm') -and -not $PSBoundParameters['Confirm'].IsPresent
if (-not $WhatIfPreference -and -not $confirmDisabled) {
    $typed = Read-Host "Type the new site name ($SiteName) to confirm creation"
    if ($typed -cne $SiteName) {
        throw 'Confirmation did not match. Nothing was changed.'
    }
}

# ---------------------------------------------------------------------------------------------
# Admin connection and existence check (read-only)
# ---------------------------------------------------------------------------------------------
$adminConn = Connect-PnPOnline -Url $AdminUrl -Interactive -ClientId $ClientId -ReturnConnection
if (-not (Test-UrlUnder -Url $adminConn.Url -Root $AdminUrl)) {
    throw "SAFETY STOP: admin connection went to $($adminConn.Url)."
}

if (Test-SiteExists -AdminConnection $adminConn) {
    throw "Refused: $SiteUrl already exists. This script only seeds a NEW site that it creates in this run."
}
try {
    # Recycle bin check (read-only). A not-found error simply means no deleted site with this URL.
    $deleted = Get-PnPTenantDeletedSite -Identity $SiteUrl -Connection $adminConn -ErrorAction SilentlyContinue
}
catch {
    $deleted = $null
}
if ($null -ne $deleted) {
    throw "Refused: a deleted site with the URL $SiteUrl is in the tenant recycle bin. Choose another -SiteName (this script never purges deleted sites)."
}

# ---------------------------------------------------------------------------------------------
# Site creation (WRITE)
# ---------------------------------------------------------------------------------------------
$siteCreated = $false
if ($PSCmdlet.ShouldProcess($SiteUrl, 'Create classic team site collection (STS#0)')) {
    Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
    New-PnPTenantSite -Title "Classic seed $SiteName" -Url $SiteUrl -Owner $Owner -Lcid $Lcid -Template 'STS#0' -TimeZone $TimeZone -Wait -Connection $adminConn
    $siteCreated = $true
    Add-CreatedItem -Step 'Site' -Kind 'Site collection (STS#0)' -Url $SiteUrl -Status 'Created'
}

if (-not $siteCreated -and -not $WhatIfPreference) {
    throw 'The site was not created (declined at the prompt). Nothing else was changed.'
}

$siteConn = $null
$customScriptChangedThisRun = $false
try {
    # -----------------------------------------------------------------------------------------
    # Custom script on the NEW site only (WRITE, admin centre)
    # -----------------------------------------------------------------------------------------
    if ($PSCmdlet.ShouldProcess($SiteUrl, 'Allow custom script on this site only (Microsoft resets it within 24 hours)')) {
        Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
        Set-PnPTenantSite -Identity $SiteUrl -DenyAddAndCustomizePages:$false -Wait -Connection $adminConn
        $customScriptChangedThisRun = $true
        $script:CustomScriptEnabledAt = Get-Date
        Add-CreatedItem -Step 'Script' -Kind 'Custom script allowed (temporary)' -Url $SiteUrl -Status 'Set'
        Write-Host "Custom script allowed at $($script:CustomScriptEnabledAt.ToString('u')). Seeding must finish within 24 hours." -ForegroundColor Yellow
    }

    if ($siteCreated) {
        $siteConn = Connect-SeedSite -Url $SiteUrl
    }

    # -----------------------------------------------------------------------------------------
    # S9 SeedTasks list (WRITE)
    # -----------------------------------------------------------------------------------------
    if ($PSCmdlet.ShouldProcess("$SiteUrl/Lists/SeedTasks", 'S9 create list SeedTasks with a Status column and 3 items')) {
        Assert-TargetSite -Connection $siteConn
        try {
            New-PnPList -Title 'SeedTasks' -Template GenericList -Url 'Lists/SeedTasks' -OnQuickLaunch -Connection $siteConn | Out-Null
            Add-PnPField -List 'SeedTasks' -DisplayName 'Status' -InternalName 'SeedStatus' -Type Choice -Choices 'Not started', 'In progress', 'Done' -AddToDefaultView -Connection $siteConn | Out-Null
            Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Prepare classic page inventory'; SeedStatus = 'Done' } -Connection $siteConn | Out-Null
            Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Review script web parts'; SeedStatus = 'In progress' } -Connection $siteConn | Out-Null
            Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Plan HTML page conversions'; SeedStatus = 'Not started' } -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S9' -Kind 'List with 3 items' -Url "$SiteUrl/Lists/SeedTasks" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S9 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S9' -Kind 'List with 3 items' -Url "$SiteUrl/Lists/SeedTasks" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S1 classic wiki page with text, image and link (WRITE)
    # -----------------------------------------------------------------------------------------
    $s1Url = "$SiteServerRelativeUrl/SitePages/Seed-Wiki.aspx"
    if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-Wiki.aspx", 'S1 create wiki page with text, image and link')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Add-PnPWikiPage -ServerRelativePageUrl $s1Url -Content (Get-SeedContent 's1-wiki-content.html') -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S1' -Kind 'Wiki page' -Url "$SiteUrl/SitePages/Seed-Wiki.aspx" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S1 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S1' -Kind 'Wiki page' -Url "$SiteUrl/SitePages/Seed-Wiki.aspx" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S2 web part page with an XsltListViewWebPart of SeedTasks (WRITE)
    # -----------------------------------------------------------------------------------------
    $s2Url = "$SiteServerRelativeUrl/Shared Documents/Seed-WebPartPage.aspx"
    if ($PSCmdlet.ShouldProcess("$SiteUrl/Shared Documents/Seed-WebPartPage.aspx", 'S2 upload web part page and add a SeedTasks list view web part')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Assert-CustomScriptWindow
            Add-PnPFile -Folder 'Shared Documents' -FileName 'Seed-WebPartPage.aspx' -Content (Get-SeedContent 's2-webpartpage.aspx') -Connection $siteConn | Out-Null
            $seedList = Get-PnPList -Identity 'SeedTasks' -Connection $siteConn
            $listId = $seedList.Id.ToString()
            $lvXml = (Get-SeedContent 's2-xsltlistview.webpart').Replace('{{LIST_ID_BRACED}}', '{' + $listId.ToUpperInvariant() + '}').Replace('{{LIST_ID}}', $listId)
            Add-PnPWebPartToWebPartPage -ServerRelativePageUrl $s2Url -Xml $lvXml -ZoneId 'Main' -ZoneIndex 0 -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S2' -Kind 'Web part page + list view' -Url "$SiteUrl/Shared Documents/Seed-WebPartPage.aspx" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S2 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S2' -Kind 'Web part page + list view' -Url "$SiteUrl/Shared Documents/Seed-WebPartPage.aspx" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S3 publishing subsite and page (WRITE) - refused on or after 2027-03-01
    # -----------------------------------------------------------------------------------------
    if (-not $SkipPublishing) {
        if ($PSCmdlet.ShouldProcess($SiteUrl, "S3 activate site feature SharePoint Server Publishing Infrastructure ($PublishingInfrastructureFeatureId)")) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-PublishingAllowed
                Enable-PnPFeature -Identity $PublishingInfrastructureFeatureId -Scope Site -Force -Connection $siteConn
                Add-CreatedItem -Step 'S3' -Kind 'Publishing infrastructure feature (site)' -Url $SiteUrl -Status 'Activated'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S3 feature activation failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S3' -Kind 'Publishing infrastructure feature (site)' -Url $SiteUrl -Status "Failed: $($_.Exception.Message)"
            }
        }
        if ($PSCmdlet.ShouldProcess("$SiteUrl/publishing", 'S3 create publishing subsite (CMSPUBLISHING#0)')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-PublishingAllowed
                New-PnPWeb -Title 'Seed publishing' -Url 'publishing' -Template 'CMSPUBLISHING#0' -Locale $Lcid -Connection $siteConn | Out-Null
                Add-CreatedItem -Step 'S3' -Kind 'Publishing subsite' -Url "$SiteUrl/publishing" -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S3 subsite failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S3' -Kind 'Publishing subsite' -Url "$SiteUrl/publishing" -Status "Failed: $($_.Exception.Message)"
            }
        }
        if ($PSCmdlet.ShouldProcess("$SiteUrl/publishing/Pages/Seed-Publishing.aspx", 'S3 create publishing page (ArticleLeft)')) {
            try {
                Assert-PublishingAllowed
                $pubConn = Connect-SeedSite -Url "$SiteUrl/publishing"
                Assert-TargetSite -Connection $pubConn
                Add-PnPPublishingPage -PageName 'Seed-Publishing' -PageTemplateName 'ArticleLeft' -Title 'Seed publishing page' -Publish -Connection $pubConn
                Add-CreatedItem -Step 'S3' -Kind 'Publishing page (ArticleLeft)' -Url "$SiteUrl/publishing/Pages/Seed-Publishing.aspx" -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S3 page failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S3' -Kind 'Publishing page (ArticleLeft)' -Url "$SiteUrl/publishing/Pages/Seed-Publishing.aspx" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }
    else {
        Write-Host 'S3 publishing skipped (-SkipPublishing).'
    }

    # -----------------------------------------------------------------------------------------
    # S4 blog subsite and post (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not $SkipBlog) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/blog", 'S4 create blog subsite (BLOG#0)')) {
            Assert-TargetSite -Connection $siteConn
            try {
                New-PnPWeb -Title 'Seed blog' -Url 'blog' -Template 'BLOG#0' -Locale $Lcid -Connection $siteConn | Out-Null
                Add-CreatedItem -Step 'S4' -Kind 'Blog subsite' -Url "$SiteUrl/blog" -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S4 subsite failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S4' -Kind 'Blog subsite' -Url "$SiteUrl/blog" -Status "Failed: $($_.Exception.Message)"
            }
        }
        if ($PSCmdlet.ShouldProcess("$SiteUrl/blog/Lists/Posts", 'S4 add blog post "Seed blog post"')) {
            try {
                $blogConn = Connect-SeedSite -Url "$SiteUrl/blog"
                Assert-TargetSite -Connection $blogConn
                Add-PnPListItem -List 'Posts' -Values @{ Title = 'Seed blog post'; Body = (Get-SeedContent 's4-blog-post-body.html') } -Connection $blogConn | Out-Null
                Add-CreatedItem -Step 'S4' -Kind 'Blog post' -Url "$SiteUrl/blog/Lists/Posts" -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S4 post failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S4' -Kind 'Blog post' -Url "$SiteUrl/blog/Lists/Posts" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }
    else {
        Write-Host 'S4 blog skipped (-SkipBlog).'
    }

    # -----------------------------------------------------------------------------------------
    # S5 Script Editor web part with static HTML/JS (WRITE)
    # -----------------------------------------------------------------------------------------
    $s5Url = "$SiteServerRelativeUrl/SitePages/Seed-ScriptStatic.aspx"
    if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-ScriptStatic.aspx", 'S5 create wiki page with a static Script Editor web part')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Assert-CustomScriptWindow
            $s5Xml = (Get-SeedContent 'scripteditor.webpart').Replace('{{TITLE}}', 'Seed static script').Replace('{{CONTENT}}', (ConvertTo-XmlText (Get-SeedContent 's5-script-static.html')))
            Add-PnPWikiPage -ServerRelativePageUrl $s5Url -Layout OneColumn -Connection $siteConn | Out-Null
            Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s5Url -Xml $s5Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -Url "$SiteUrl/SitePages/Seed-ScriptStatic.aspx" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S5 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -Url "$SiteUrl/SitePages/Seed-ScriptStatic.aspx" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S6 Script Editor web part calling SharePoint REST (WRITE)
    # -----------------------------------------------------------------------------------------
    $s6Url = "$SiteServerRelativeUrl/SitePages/Seed-ScriptRest.aspx"
    if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-ScriptRest.aspx", 'S6 create wiki page with a Script Editor web part that reads SeedTasks via REST')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Assert-CustomScriptWindow
            $s6Html = (Get-SeedContent 's6-script-rest.html').Replace('{{SITE_SERVER_RELATIVE_URL}}', $SiteServerRelativeUrl)
            $s6Xml = (Get-SeedContent 'scripteditor.webpart').Replace('{{TITLE}}', 'Seed REST script').Replace('{{CONTENT}}', (ConvertTo-XmlText $s6Html))
            Add-PnPWikiPage -ServerRelativePageUrl $s6Url -Layout OneColumn -Connection $siteConn | Out-Null
            Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s6Url -Xml $s6Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -Url "$SiteUrl/SitePages/Seed-ScriptRest.aspx" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S6 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -Url "$SiteUrl/SitePages/Seed-ScriptRest.aspx" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S7 Content Editor web part linked to SiteAssets/seed-cewp.html (WRITE)
    # -----------------------------------------------------------------------------------------
    $s7Url = "$SiteServerRelativeUrl/SitePages/Seed-CEWP.aspx"
    if ($PSCmdlet.ShouldProcess("$SiteUrl/SiteAssets/seed-cewp.html", 'S7 upload seed-cewp.html to Site Assets (creates the library if missing)')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Assert-CustomScriptWindow
            $assets = Get-PnPList -Identity 'Site Assets' -Connection $siteConn -ErrorAction SilentlyContinue
            if ($null -eq $assets) {
                New-PnPList -Title 'Site Assets' -Template DocumentLibrary -Url 'SiteAssets' -Connection $siteConn | Out-Null
            }
            Add-PnPFile -Folder 'SiteAssets' -FileName 'seed-cewp.html' -Content (Get-SeedContent 's7-seed-cewp.html') -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S7' -Kind 'Linked HTML file (jQuery)' -Url "$SiteUrl/SiteAssets/seed-cewp.html" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S7 upload failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S7' -Kind 'Linked HTML file (jQuery)' -Url "$SiteUrl/SiteAssets/seed-cewp.html" -Status "Failed: $($_.Exception.Message)"
        }
    }
    if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-CEWP.aspx", 'S7 create wiki page with a Content Editor web part linked to seed-cewp.html')) {
        Assert-TargetSite -Connection $siteConn
        try {
            Assert-CustomScriptWindow
            $s7Xml = (Get-SeedContent 's7-cewp.dwp').Replace('{{CONTENT_LINK}}', "$SiteServerRelativeUrl/SiteAssets/seed-cewp.html")
            Add-PnPWikiPage -ServerRelativePageUrl $s7Url -Layout OneColumn -Connection $siteConn | Out-Null
            Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s7Url -Xml $s7Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
            Add-CreatedItem -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -Url "$SiteUrl/SitePages/Seed-CEWP.aspx" -Status 'Created'
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S7 page failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -Url "$SiteUrl/SitePages/Seed-CEWP.aspx" -Status "Failed: $($_.Exception.Message)"
        }
    }

    # -----------------------------------------------------------------------------------------
    # S8 sample HTML pages in Site Pages (WRITE) - only if the HTML pages feature is present
    # -----------------------------------------------------------------------------------------
    $htmlPagesActive = $false
    if ($null -ne $siteConn) {
        $htmlFeature = Get-PnPFeature -Identity $HtmlPagesFeatureId -Scope Web -Connection $siteConn -ErrorAction SilentlyContinue
        $htmlPagesActive = ($null -ne $htmlFeature -and $null -ne $htmlFeature.PSObject.Properties['DefinitionId'] -and $htmlFeature.DefinitionId -ne [guid]::Empty)
    }
    if (-not $htmlPagesActive -and -not $WhatIfPreference) {
        Write-Warning "S8 skipped: the HTML pages feature ($HtmlPagesFeatureId) is not active on $SiteUrl (FINDINGS F-02). Re-run S8 by hand once it has rolled out."
        Add-CreatedItem -Step 'S8' -Kind 'HTML pages' -Url "$SiteUrl/SitePages" -Status 'Skipped: HTML pages feature not active'
    }
    else {
        foreach ($htmlName in @('seed-clean.html', 'seed-external.html', 'seed-chart.html')) {
            if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/$htmlName", "S8 upload HTML page $htmlName to Site Pages")) {
                Assert-TargetSite -Connection $siteConn
                try {
                    Add-PnPFile -Folder 'SitePages' -FileName $htmlName -Content (Get-SeedContent $htmlName) -Connection $siteConn | Out-Null
                    Add-CreatedItem -Step 'S8' -Kind 'HTML page' -Url "$SiteUrl/SitePages/$htmlName" -Status 'Created'
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S8 upload of $htmlName failed (is 'Allow HTML files' on for Site Pages?): $($_.Exception.Message)"
                    Add-CreatedItem -Step 'S8' -Kind 'HTML page' -Url "$SiteUrl/SitePages/$htmlName" -Status "Failed: $($_.Exception.Message)"
                }
            }
        }
    }
}
finally {
    # -----------------------------------------------------------------------------------------
    # Restore "custom script not allowed" on the new site (WRITE) - runs even if a step failed.
    # Lowest-risk default: do not leave custom script open for up to 24 hours.
    # -----------------------------------------------------------------------------------------
    $customScriptRestored = $false
    if (($customScriptChangedThisRun -or $WhatIfPreference) -and -not $LeaveCustomScriptEnabled) {
        if ($PSCmdlet.ShouldProcess($SiteUrl, 'Set custom script back to not allowed on this site')) {
            Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
            Set-PnPTenantSite -Identity $SiteUrl -DenyAddAndCustomizePages -Wait -Connection $adminConn
            Add-CreatedItem -Step 'Script' -Kind 'Custom script blocked again' -Url $SiteUrl -Status 'Set'
            $customScriptRestored = $true
        }
    }
    # Warn whenever custom script was opened in this run and not closed again (declined prompt or opt-out).
    if ($customScriptChangedThisRun -and -not $customScriptRestored) {
        Write-Warning "Custom script is still allowed on $SiteUrl. Microsoft resets it within 24 hours."
    }
}

# ---------------------------------------------------------------------------------------------
# Summary, manifest and (not executed) clean-up command
# ---------------------------------------------------------------------------------------------
Write-Host ''
Write-Host 'Summary of created items' -ForegroundColor Cyan
$script:Created | Format-Table -AutoSize -Wrap | Out-Host

$manifestPath = Join-Path (Get-Location) ("seed-manifest-$SiteName-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.local.json')
if ($PSCmdlet.ShouldProcess($manifestPath, 'Write local JSON manifest of created items')) {
    $manifest = [ordered]@{
        script = 'scripts/SEED-TEST-SITE.ps1'
        createdUtc = (Get-Date).ToUniversalTime().ToString('o')
        siteUrl = $SiteUrl
        skipPublishing = [bool]$SkipPublishing
        skipBlog = [bool]$SkipBlog
        customScriptRestored = $customScriptRestored
        items = @($script:Created)
    }
    $manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $manifestPath -Encoding utf8
    Write-Host "Manifest written: $manifestPath"
}

Write-Host ''
Write-Host 'Clean-up when you no longer need the seed site (WRITE - deletes the whole site; NOT run by this script):' -ForegroundColor Yellow
Write-Host "  # Connect-PnPOnline -Url '$AdminUrl' -Interactive -ClientId '$ClientId'"
Write-Host "  # Remove-PnPTenantSite -Url '$SiteUrl'"
# Remove-PnPTenantSite -Url $SiteUrl -Connection $adminConn   # intentionally commented out; never executed
