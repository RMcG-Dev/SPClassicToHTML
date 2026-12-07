<#
.SYNOPSIS
    WRITE SCRIPT - creates a NEW site collection and content. Never run against an existing site.
    Exception: -ExistingSeedSite adds missing seed items to a seed site this script created earlier
    (the site must carry the seed marker, or the Round 1 seed title plus its seed manifest).

.DESCRIPTION
    ##########################################################################################
    #  WRITE SCRIPT - creates a NEW site collection and content.                              #
    #  Never run against an existing site (other than an earlier seed site, see below).       #
    #                                                                                         #
    #  This script creates ONE new classic team site (STS#0) at                               #
    #      https://<TenantName>.sharepoint.com/sites/<SiteName>                               #
    #  and seeds it with the classic test content listed below (S1-S15), so the Classic to    #
    #  HTML Pages scanner and the Convert module can be checked against known expectations.  #
    #  It refuses to run if that site already exists, and every write it makes is checked to #
    #  target only the seed site or its subsites.                                             #
    #                                                                                         #
    #  -ExistingSeedSite: instead of creating the site, adds the seed items that are missing  #
    #  to an EXISTING seed site. Refused unless the site description carries the seed marker  #
    #  "Classic to HTML Pages seed site - safe to delete", or the site title is               #
    #  "Classic seed <SiteName>" AND -PriorManifestPath names that site's seed manifest       #
    #  (Round 1 seed sites have no marker yet; the marker is then added). Items that already  #
    #  exist are skipped, never overwritten.                                                  #
    ##########################################################################################

    What it does:
      Site   New-PnPTenantSite -Template STS#0 (classic team site), English (1033). Skipped with
             -ExistingSeedSite.
      Marker The site description is set to "Classic to HTML Pages seed site - safe to delete"
             (Set-PnPWeb -Description). scripts/RESET-SEED-SITE.ps1 refuses any site without it.
      Script Custom script is allowed on the seed site only (Set-PnPTenantSite -Identity <seed site>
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
             the site; otherwise it is skipped with a warning (FINDINGS F-02). Uploading .html
             into Site Pages also needs "Allow HTML files" on the Site Pages library (File types);
             if an upload is refused, the script warns and carries on.
      S10    Two-column wiki page /SitePages/Seed-TwoColumns.aspx (Add-PnPWikiPage -Layout TwoColumns,
             then Set-PnPWikiPageContent with the two-column layout HTML in
             seed-content/s10-wiki-two-columns.html). Links to S1 and S11.
      S11    Web part page with several zones /Shared Documents/Seed-WebPartZones.aspx
             (seed-content/s11-webpartpage-zones.aspx: zones Header, LeftColumn, Body). Header: a
             Content Editor web part with inline links to S1 and S10; LeftColumn: a SeedTasks list
             view; Body: a Content Editor web part with plain text. Needs custom script.
      S12    Publishing page /publishing/Pages/Seed-PublishingFields.aspx (ArticleLeft) with the page
             fields Title, PublishingPageContent, PublishingRollupImage and ArticleByLine set
             (Set-PnPListItem), then checked in as a major version (Set-PnPFileCheckedIn -Approve).
             Same 2027-03-01 guard as S3; skipped with -SkipPublishing.
      S13    Wiki page /SitePages/Seed-Unsupported.aspx with an XML web part (XmlWebPart), which the
             PnP transformation removes (FINDINGS F-09). Needs custom script.
      S14    Empty wiki page /SitePages/Seed-EmptyLinked.aspx (layout only, no text), linked from S1
             (S15) and from the seed site's Quick Launch (Add-PnPNavigationNode), for F3 tests.
             With -SetEmptyWelcomePage (default OFF): a second empty page /SitePages/Seed-EmptyWelcome.aspx
             becomes the seed site's welcome page (Set-PnPHomePage). The previous welcome page is
             recorded in the manifest so RESET-SEED-SITE.ps1 can put it back. Only ever on the
             seed site.
      S15    Pages linking to each other for reconciliation and redirect tests: S1 -> S10, S11, S14
             (S1 content is rewritten with seed-content/s15-s1-links.html appended); S10 -> S1, S11;
             S11 -> S1, S10.
      End    Custom script is set back to "not allowed" on the seed site (Set-PnPTenantSite
             -DenyAddAndCustomizePages) unless -LeaveCustomScriptEnabled is given. This also runs
             if a step fails. The seeded script web parts stay on the pages; they simply can no
             longer be edited, which is the realistic future state.
      Output A summary table of created items and a JSON seed manifest
             (seed-manifest-<SiteName>-<timestamp>.local.json, git-ignored by *.local.json) in the
             current folder, written even if a step fails. Every created object is recorded with its
             path, object type, unique id (files), seed run id and status; RESET-SEED-SITE.ps1 uses it.
             A clean-up command is printed but never executed.

    Safety rules built in:
      - Refuses a SiteName equal to or containing 'SharePointSearchDirectoryAgent' (case-insensitive)
        or any name in $ProtectedSiteNames.
      - Refuses if the site already exists (Get-PnPTenantSite), so it only ever seeds a site it
        created in this run, unless -ExistingSeedSite is given and the seed marker checks pass.
      - Every write is wrapped in  if ($PSCmdlet.ShouldProcess(<target>, <action>)) { ... }  and the
        first statement in each such block is Assert-TargetSite (the connection URL must start with
        the seed site URL) or Assert-AdminTarget (admin connection and -Identity equal to the seed
        site URL). tests/scripts/seedScript.test.ts checks this statically.
      - Every PnP cmdlet is given an explicit -Connection, so there is no reliance on "the current
        connection".
      - With -ExistingSeedSite, existing items are skipped (never overwritten or duplicated).
      - No tenant name is stored in this file; it is built only from -TenantName.

    Confirmation behaviour:
      - -WhatIf: signs in and runs the read-only pre-checks (protected names, site existence, seed
        marker), then prints "What if: ..." for every write. Nothing is created and no local file is
        written.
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

    CMDLET VERIFICATION, Round 2 additions (read 2026-12-05, same source; page = <Cmdlet>.md):
      | Cmdlet                     | Parameters used                                          | Result   |
      |----------------------------|----------------------------------------------------------|----------|
      | Add-PnPWikiPage            | -ServerRelativePageUrl -Layout TwoColumns|OneColumn      | verified (accepted values: OneColumn, OneColumnSideBar, TwoColumns, TwoColumnsHeader, TwoColumnsHeaderFooter, ThreeColumns, ThreeColumnsHeader, ThreeColumnsHeaderFooter, Custom) |
      | Set-PnPWikiPageContent     | -ServerRelativePageUrl -Content                          | verified |
      | Set-PnPWeb                 | -Description                                             | verified |
      | Get-PnPWeb                 | -Includes                                                | verified |
      | Get-PnPSubWeb              | -Includes ServerRelativeUrl                              | verified |
      | Get-PnPFile                | -Url -AsListItem -ThrowExceptionIfFileNotFound           | verified |
      | Set-PnPListItem            | -List -Identity -Values                                  | verified |
      | Set-PnPFileCheckedIn       | -Url -CheckInType MajorCheckIn -Comment -Approve         | verified |
      | Add-PnPNavigationNode      | -Location QuickLaunch -Title -Url                        | verified |
      | Get-PnPNavigationNode      | -Location QuickLaunch                                    | verified |
      | Get-PnPHomePage            | -Connection                                              | verified |
      | Set-PnPHomePage            | -RootFolderRelativeUrl                                   | verified |
    UNVERIFIED (not run; no tenant was contacted when this script was written):
      - Web part XML shapes (XsltListViewWebPart with ListUrl/ListName/ListId, ScriptEditorWebPart
        Content property, ContentEditorWebPart v2 ContentLink and inline Content, XmlWebPart v2 XML
        and XSL) are the well-known SharePoint formats. Whether SharePoint Online still accepts an
        XmlWebPart on a page with custom script allowed is UNVERIFIED; S13 reports a failure if not.
      - The two-column wiki layout HTML (layoutsTable / layoutsData "false,false,2") is the well-known
        WikiField format; Set-PnPWikiPageContent replaces the whole WikiField with it.
      - That the uploaded .aspx gets HTML_x0020_File_x0020_Type = SharePoint.WebPartPage.Document.
      - That STS#0 and BLOG#0 can still be created on the tenant; failures are reported per step.
      - Not-found error text of Get-PnPTenantSite and Get-PnPFile (any other error stops the run).
      - Whether .html uploads to Site Pages succeed with custom script allowed but "Allow HTML files" off.
      - That a page created by Add-PnPPublishingPage without -Publish is checked out to you, so that
        Set-PnPListItem and Set-PnPFileCheckedIn succeed; failures are reported per step.
      - The PublishingRollupImage value format (an <img> element string) for Set-PnPListItem.

.PARAMETER TenantName
    Tenant short name, as in https://<TenantName>.sharepoint.com (lower case letters, digits, hyphen).
.PARAMETER SiteName
    Name of the seed site under /sites/ (3-50 letters, digits or hyphens). Must not exist yet, unless
    -ExistingSeedSite is given.
.PARAMETER Owner
    UPN of the site collection owner, for example admin@contoso.onmicrosoft.com.
.PARAMETER ClientId
    Application (client) id of your Entra ID app registration for PnP interactive sign-in.
.PARAMETER TimeZone
    SharePoint time zone id (Int32). Default 76 (Canberra, Melbourne, Sydney). See Get-PnPTimeZoneId.
.PARAMETER SkipPublishing
    Skip S3 and S12. Required on or after 2027-03-01.
.PARAMETER SkipBlog
    Skip S4.
.PARAMETER LeaveCustomScriptEnabled
    Do not set custom script back to "not allowed" at the end (Microsoft still resets it within 24 hours).
.PARAMETER ExistingSeedSite
    Add missing seed items to an existing seed site instead of creating a new site (see DESCRIPTION).
.PARAMETER PriorManifestPath
    With -ExistingSeedSite on a Round 1 seed site that has no marker yet: the seed manifest that
    SEED-TEST-SITE.ps1 wrote when it created the site (its siteUrl must equal the seed site URL).
.PARAMETER SetEmptyWelcomePage
    S14: also create Seed-EmptyWelcome.aspx and make it the seed site's welcome page. Default OFF.

.EXAMPLE
    ./scripts/SEED-TEST-SITE.ps1 -TenantName contoso -SiteName ClassicSeed01 -Owner admin@contoso.onmicrosoft.com -ClientId 00000000-0000-0000-0000-000000000000 -WhatIf

.EXAMPLE
    ./scripts/SEED-TEST-SITE.ps1 -TenantName contoso -SiteName ClassicSeed01 -Owner admin@contoso.onmicrosoft.com -ClientId 00000000-0000-0000-0000-000000000000

.EXAMPLE
    # Add the Round 2 items (S10-S15) to the Round 1 seed site. Dry run first.
    ./scripts/SEED-TEST-SITE.ps1 -TenantName contoso -SiteName ClassicSeed01 -Owner admin@contoso.onmicrosoft.com -ClientId 00000000-0000-0000-0000-000000000000 -ExistingSeedSite -PriorManifestPath C:\Projects\c2h-local\seed-manifest-ClassicSeed01-20261204-101500.local.json -WhatIf

.NOTES
    Remove only the seeded content (WRITE, recycle bin): scripts/RESET-SEED-SITE.ps1 with the manifest.
    Clean-up of the whole seed site (WRITE, deletes the whole seed site; NOT executed by this script):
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

    [switch]$LeaveCustomScriptEnabled,

    [switch]$ExistingSeedSite,

    [string]$PriorManifestPath,

    [switch]$SetEmptyWelcomePage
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
$Lcid = 1033                    # English, so list titles such as "Posts" and "Pages" are predictable

# Seed marker: written to the site description. RESET-SEED-SITE.ps1 refuses any site without it.
$SeedMarker = 'Classic to HTML Pages seed site - safe to delete'
$SeedTitle = "Classic seed $SiteName"
$ManifestSchema = 'classic-to-html-pages/seed-manifest'
$SeedRunId = 'seed-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 6)

$SiteServerRelativeUrl = "/sites/$SiteName"
$SiteUrl = "https://$TenantName.sharepoint.com$SiteServerRelativeUrl"
$AdminUrl = "https://$TenantName-admin.sharepoint.com"
$ContentDir = Join-Path $PSScriptRoot 'seed-content'

# Page locations (server-relative). Round 1 items keep their names; Round 2 items are S10-S15.
$s1Url = "$SiteServerRelativeUrl/SitePages/Seed-Wiki.aspx"
$s2Url = "$SiteServerRelativeUrl/Shared Documents/Seed-WebPartPage.aspx"
$s3Url = "$SiteServerRelativeUrl/publishing/Pages/Seed-Publishing.aspx"
$s5Url = "$SiteServerRelativeUrl/SitePages/Seed-ScriptStatic.aspx"
$s6Url = "$SiteServerRelativeUrl/SitePages/Seed-ScriptRest.aspx"
$s7HtmlUrl = "$SiteServerRelativeUrl/SiteAssets/seed-cewp.html"
$s7Url = "$SiteServerRelativeUrl/SitePages/Seed-CEWP.aspx"
$s10Url = "$SiteServerRelativeUrl/SitePages/Seed-TwoColumns.aspx"
$s11Url = "$SiteServerRelativeUrl/Shared Documents/Seed-WebPartZones.aspx"
$s12Url = "$SiteServerRelativeUrl/publishing/Pages/Seed-PublishingFields.aspx"
$s13Url = "$SiteServerRelativeUrl/SitePages/Seed-Unsupported.aspx"
$s14Url = "$SiteServerRelativeUrl/SitePages/Seed-EmptyLinked.aspx"
$s14WelcomeUrl = "$SiteServerRelativeUrl/SitePages/Seed-EmptyWelcome.aspx"
$s14NavTitle = 'Seed empty page'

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
    # SAFETY: the connection used for a write must point at the seed site or one of its subsites.
    param($Connection)
    if ($null -eq $Connection -or [string]::IsNullOrEmpty($Connection.Url)) {
        throw 'SAFETY STOP: no connection to the seed site.'
    }
    if (-not (Test-UrlUnder -Url $Connection.Url -Root $SiteUrl)) {
        throw "SAFETY STOP: the connection points at $($Connection.Url), which is not the seed site $SiteUrl."
    }
}

function Assert-AdminTarget {
    # SAFETY: admin-centre writes must use the admin connection and name exactly the seed site.
    param($Connection, [string]$Identity)
    if ($null -eq $Connection -or -not (Test-UrlUnder -Url $Connection.Url -Root $AdminUrl)) {
        throw 'SAFETY STOP: the admin connection is not the expected admin centre.'
    }
    if (-not $Identity.TrimEnd('/').Equals($SiteUrl, [StringComparison]::OrdinalIgnoreCase)) {
        throw "SAFETY STOP: the admin write targets $Identity, not the seed site $SiteUrl."
    }
}

function Assert-CustomScriptWindow {
    if ($null -eq $script:CustomScriptEnabledAt) {
        throw 'SAFETY STOP: custom script was not allowed on the seed site in this run, so script content cannot be seeded.'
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

function ConvertTo-AbsoluteUrl {
    param([string]$ServerRelativeUrl)
    return "https://$TenantName.sharepoint.com$ServerRelativeUrl"
}

function Add-CreatedItem {
    # In-memory record only (not a tenant write). Every entry carries the seed run id, the object
    # type and the details RESET-SEED-SITE.ps1 needs to remove exactly this object and nothing else.
    # ObjectType: site, setting, feature, web, list, listItem, file, navigationNode, homePage,
    # contentUpdate, none (a failed or skipped step). RESET removes only web (opt-in), list, listItem, file, navigationNode and
    # homePage (restore) entries whose Status starts with 'Created' or 'Set'.
    param(
        [string]$Step,
        [string]$Kind,
        [string]$Url,
        [string]$Status,
        [ValidateSet('site', 'setting', 'feature', 'web', 'list', 'listItem', 'file', 'navigationNode', 'homePage', 'contentUpdate', 'none')]
        [string]$ObjectType = 'setting',
        [string]$ServerRelativeUrl = '',
        [string]$WebUrl = '',
        [hashtable]$Details = @{}
    )
    # A failed or skipped step created nothing, so it has no object type (Round 3 live run: failed
    # pages were labelled 'setting' in the summary). RESET never removes 'none' entries.
    if ($Status.StartsWith('Failed') -or $Status.StartsWith('Skipped')) {
        $ObjectType = 'none'
    }
    $entry = [ordered]@{
        Step = $Step
        Kind = $Kind
        Url = $Url
        Status = $Status
        ObjectType = $ObjectType
        ServerRelativeUrl = $ServerRelativeUrl
        WebUrl = $WebUrl
        UniqueId = $null
        Version = $null
        ListTitle = $null
        ListId = $null
        ListItemId = $null
        WebId = $null
        NavigationNodeId = $null
        NavigationTitle = $null
        PreviousHomePage = $null
        NewHomePage = $null
        SeedRunId = $SeedRunId
        RecordedUtc = (Get-Date).ToUniversalTime().ToString('o')
    }
    foreach ($key in $Details.Keys) {
        $entry[$key] = $Details[$key]
    }
    $script:Created.Add([pscustomobject]$entry)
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
        throw "Could not confirm whether $SiteUrl exists, so nothing was changed. Error: $($_.Exception.Message)"
    }
}

function Get-SeedFileState {
    # Read-only. Returns UniqueId, version label and item id of a file, or $null if it does not exist.
    param($Connection, [string]$ServerRelativeUrl)
    if ($null -eq $Connection) {
        return $null
    }
    try {
        $item = Get-PnPFile -Url $ServerRelativeUrl -AsListItem -ThrowExceptionIfFileNotFound -Connection $Connection -ErrorAction Stop
    }
    catch {
        if ($_.Exception.Message -match 'not found|does not exist|404|cannot find') {
            return $null
        }
        throw
    }
    if ($null -eq $item) {
        return $null
    }
    return [pscustomobject]@{
        UniqueId = "$($item.FieldValues['UniqueId'])"
        Version = "$($item.FieldValues['_UIVersionString'])"
        ListItemId = $item.Id
    }
}

function Add-FileItem {
    # In-memory record of a created file, with its UniqueId and version read back (read-only).
    # -OnlyIfPresent is used after a failed step: a file that exists now was created by this run,
    # because existing files are skipped before any write.
    param([string]$Step, [string]$Kind, [string]$ServerRelativeUrl, $Connection, [string]$Status, [switch]$OnlyIfPresent)
    $state = $null
    try {
        $state = Get-SeedFileState -Connection $Connection -ServerRelativeUrl $ServerRelativeUrl
    }
    catch {
        $state = $null
    }
    if ($OnlyIfPresent -and $null -eq $state) {
        return
    }
    $details = @{}
    if ($null -ne $state) {
        $details = @{ UniqueId = $state.UniqueId; Version = $state.Version; ListItemId = $state.ListItemId }
    }
    $webUrl = ''
    if ($null -ne $Connection) {
        $webUrl = $Connection.Url
    }
    Add-CreatedItem -Step $Step -Kind $Kind -Url (ConvertTo-AbsoluteUrl $ServerRelativeUrl) -Status $Status -ObjectType 'file' -ServerRelativeUrl $ServerRelativeUrl -WebUrl $webUrl -Details $details
}

function Test-AlreadyPresent {
    # Read-only. Only with -ExistingSeedSite: returns $true (and records a skip) when the target
    # already exists, so the step is skipped and nothing is overwritten or duplicated.
    param(
        [ValidateSet('file', 'list', 'web', 'siteFeature', 'navigationNode')]
        [string]$Type,
        [string]$Value,
        $Connection,
        [string]$Step,
        [string]$Kind,
        [string]$Url
    )
    if (-not $ExistingSeedSite -or $null -eq $Connection) {
        return $false
    }
    $present = $false
    switch ($Type) {
        'file' {
            $present = ($null -ne (Get-SeedFileState -Connection $Connection -ServerRelativeUrl $Value))
        }
        'list' {
            $present = ($null -ne (Get-PnPList -Identity $Value -Connection $Connection -ErrorAction SilentlyContinue))
        }
        'web' {
            $present = ($null -ne (Get-PnPSubWeb -Includes ServerRelativeUrl -Connection $Connection | Where-Object { $_.ServerRelativeUrl -ieq $Value }))
        }
        'siteFeature' {
            $f = Get-PnPFeature -Identity $Value -Scope Site -Connection $Connection -ErrorAction SilentlyContinue
            $present = ($null -ne $f -and $null -ne $f.PSObject.Properties['DefinitionId'] -and $f.DefinitionId -ne [guid]::Empty)
        }
        'navigationNode' {
            $present = ($null -ne (Get-PnPNavigationNode -Location QuickLaunch -Connection $Connection | Where-Object { $_.Title -eq $Value }))
        }
    }
    if ($present) {
        Write-Host "$Step skipped: $Url already exists on the seed site (nothing overwritten)."
        Add-CreatedItem -Step $Step -Kind $Kind -Url $Url -Status 'Skipped: already exists'
    }
    return $present
}

function Test-PriorManifest {
    # Read-only (local file). True when the file is a seed manifest written by this script for $SiteUrl.
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        return $false
    }
    try {
        $m = Get-Content -LiteralPath $Path -Raw -Encoding utf8 | ConvertFrom-Json
    }
    catch {
        return $false
    }
    if ($null -eq $m.PSObject.Properties['siteUrl'] -or $null -eq $m.PSObject.Properties['script']) {
        return $false
    }
    return ("$($m.script)" -eq 'scripts/SEED-TEST-SITE.ps1' -and "$($m.siteUrl)".TrimEnd('/').Equals($SiteUrl, [StringComparison]::OrdinalIgnoreCase))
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

if ($PSBoundParameters.ContainsKey('PriorManifestPath') -and -not $ExistingSeedSite) {
    throw 'Refused: -PriorManifestPath is only used with -ExistingSeedSite.'
}

$requiredFiles = @(
    's1-wiki-content.html', 's2-webpartpage.aspx', 's2-xsltlistview.webpart', 's4-blog-post-body.html',
    'scripteditor.webpart', 's5-script-static.html', 's6-script-rest.html', 's7-cewp.dwp', 's7-seed-cewp.html',
    'seed-clean.html', 'seed-external.html', 'seed-chart.html',
    's10-wiki-two-columns.html', 's11-webpartpage-zones.aspx', 's11-cewp-inline.dwp', 's11-header-links.html',
    's11-body.html', 's12-publishing-content.html', 's13-xml.dwp', 's15-s1-links.html'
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
if ($ExistingSeedSite) {
    Write-Host 'Mode     : -ExistingSeedSite (adds missing seed items to an existing seed site; no site is created)' -ForegroundColor Yellow
}
Write-Host "Seed site: $SiteUrl"
Write-Host "Owner    : $Owner"
Write-Host "TimeZone : $TimeZone"
Write-Host "Run id   : $SeedRunId"
Write-Host "Steps    : S9 S1 S2 $(if ($SkipPublishing) { '(S3 skipped)' } else { 'S3' }) $(if ($SkipBlog) { '(S4 skipped)' } else { 'S4' }) S5 S6 S7 S8 S10 S11 $(if ($SkipPublishing) { '(S12 skipped)' } else { 'S12' }) S13 S14 S15"
Write-Host "Welcome  : $(if ($SetEmptyWelcomePage) { 'S14 sets Seed-EmptyWelcome.aspx as the seed site welcome page' } else { 'unchanged (-SetEmptyWelcomePage not given)' })"
Write-Host ''

# Typed confirmation, unless -WhatIf or an explicit -Confirm:$false.
$confirmDisabled = $PSBoundParameters.ContainsKey('Confirm') -and -not $PSBoundParameters['Confirm'].IsPresent
if (-not $WhatIfPreference -and -not $confirmDisabled) {
    $prompt = if ($ExistingSeedSite) { "Type the seed site name ($SiteName) to confirm adding seed items to it" } else { "Type the new site name ($SiteName) to confirm creation" }
    $typed = Read-Host $prompt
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

$siteExistsAlready = $false
if (Test-SiteExists -AdminConnection $adminConn) {
    if (-not $ExistingSeedSite) {
        throw "Refused: $SiteUrl already exists. This script only seeds a NEW site that it creates in this run (or, with -ExistingSeedSite, a seed site that carries the seed marker)."
    }
    $siteExistsAlready = $true
}
elseif ($ExistingSeedSite) {
    throw "Refused: -ExistingSeedSite was given but $SiteUrl does not exist. Nothing was changed."
}

if (-not $ExistingSeedSite) {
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
}

# ---------------------------------------------------------------------------------------------
# Existing seed site: seed marker check (read-only)
# ---------------------------------------------------------------------------------------------
$siteConn = $null
$markerPresent = $false
if ($siteExistsAlready) {
    $siteConn = Connect-SeedSite -Url $SiteUrl
    $web = Get-PnPWeb -Includes Title, Description -Connection $siteConn
    $markerPresent = ("$($web.Description)".IndexOf($SeedMarker, [StringComparison]::OrdinalIgnoreCase) -ge 0)
    if (-not $markerPresent) {
        $titleMatches = ("$($web.Title)" -ceq $SeedTitle)
        if (-not ($titleMatches -and (Test-PriorManifest -Path $PriorManifestPath))) {
            throw "Refused: $SiteUrl does not carry the seed marker ('$SeedMarker' in the site description). A Round 1 seed site is accepted only when its title is '$SeedTitle' AND -PriorManifestPath names the seed manifest written for this site. Nothing was changed."
        }
        Write-Host 'Round 1 seed site recognised by its title and seed manifest; the seed marker will be added.' -ForegroundColor Yellow
    }
}

# ---------------------------------------------------------------------------------------------
# Site creation (WRITE)
# ---------------------------------------------------------------------------------------------
$siteCreated = $false
if (-not $ExistingSeedSite) {
    if ($PSCmdlet.ShouldProcess($SiteUrl, 'Create classic team site collection (STS#0)')) {
        Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
        New-PnPTenantSite -Title $SeedTitle -Url $SiteUrl -Owner $Owner -Lcid $Lcid -Template 'STS#0' -TimeZone $TimeZone -Wait -Connection $adminConn
        $siteCreated = $true
        Add-CreatedItem -Step 'Site' -Kind 'Site collection (STS#0)' -Url $SiteUrl -Status 'Created' -ObjectType 'site'
    }

    if (-not $siteCreated -and -not $WhatIfPreference) {
        throw 'The site was not created (declined at the prompt). Nothing else was changed.'
    }
}

$customScriptChangedThisRun = $false
$customScriptRestored = $false
try {
    if ($siteCreated) {
        $siteConn = Connect-SeedSite -Url $SiteUrl
    }

    # -----------------------------------------------------------------------------------------
    # Seed marker in the site description (WRITE, seed site only)
    # -----------------------------------------------------------------------------------------
    if (-not $markerPresent) {
        if ($PSCmdlet.ShouldProcess($SiteUrl, "Set the site description to the seed marker '$SeedMarker'")) {
            Assert-TargetSite -Connection $siteConn
            Set-PnPWeb -Description $SeedMarker -Connection $siteConn
            Add-CreatedItem -Step 'Marker' -Kind 'Seed marker in site description' -Url $SiteUrl -Status 'Set' -ObjectType 'setting'
        }
    }

    # -----------------------------------------------------------------------------------------
    # Custom script on the seed site only (WRITE, admin centre)
    # -----------------------------------------------------------------------------------------
    if ($PSCmdlet.ShouldProcess($SiteUrl, 'Allow custom script on this site only (Microsoft resets it within 24 hours)')) {
        Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
        Set-PnPTenantSite -Identity $SiteUrl -DenyAddAndCustomizePages:$false -Wait -Connection $adminConn
        $customScriptChangedThisRun = $true
        $script:CustomScriptEnabledAt = Get-Date
        Add-CreatedItem -Step 'Script' -Kind 'Custom script allowed (temporary)' -Url $SiteUrl -Status 'Set' -ObjectType 'setting'
        Write-Host "Custom script allowed at $($script:CustomScriptEnabledAt.ToString('u')). Seeding must finish within 24 hours." -ForegroundColor Yellow
    }

    # -----------------------------------------------------------------------------------------
    # S9 SeedTasks list (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type list -Value 'SeedTasks' -Connection $siteConn -Step 'S9' -Kind 'List with 3 items' -Url "$SiteUrl/Lists/SeedTasks")) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/Lists/SeedTasks", 'S9 create list SeedTasks with a Status column and 3 items')) {
            Assert-TargetSite -Connection $siteConn
            try {
                $seedTasks = New-PnPList -Title 'SeedTasks' -Template GenericList -Url 'Lists/SeedTasks' -OnQuickLaunch -Connection $siteConn
                $seedTasksId = $null
                if ($null -ne $seedTasks) {
                    $seedTasksId = "$($seedTasks.Id)"
                }
                Add-PnPField -List 'SeedTasks' -DisplayName 'Status' -InternalName 'SeedStatus' -Type Choice -Choices 'Not started', 'In progress', 'Done' -AddToDefaultView -Connection $siteConn | Out-Null
                Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Prepare classic page inventory'; SeedStatus = 'Done' } -Connection $siteConn | Out-Null
                Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Review script web parts'; SeedStatus = 'In progress' } -Connection $siteConn | Out-Null
                Add-PnPListItem -List 'SeedTasks' -Values @{ Title = 'Plan HTML page conversions'; SeedStatus = 'Not started' } -Connection $siteConn | Out-Null
                Add-CreatedItem -Step 'S9' -Kind 'List with 3 items' -Url "$SiteUrl/Lists/SeedTasks" -Status 'Created' -ObjectType 'list' -WebUrl $SiteUrl -Details @{ ListTitle = 'SeedTasks'; ListId = $seedTasksId }
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S9 failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S9' -Kind 'List with 3 items' -Url "$SiteUrl/Lists/SeedTasks" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S1 classic wiki page with text, image and link (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s1Url -Connection $siteConn -Step 'S1' -Kind 'Wiki page' -Url (ConvertTo-AbsoluteUrl $s1Url))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-Wiki.aspx", 'S1 create wiki page with text, image and link')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Add-PnPWikiPage -ServerRelativePageUrl $s1Url -Content (Get-SeedContent 's1-wiki-content.html') -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S1' -Kind 'Wiki page' -ServerRelativeUrl $s1Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S1 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S1' -Kind 'Wiki page' -ServerRelativeUrl $s1Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S1' -Kind 'Wiki page' -Url "$SiteUrl/SitePages/Seed-Wiki.aspx" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S2 web part page with an XsltListViewWebPart of SeedTasks (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s2Url -Connection $siteConn -Step 'S2' -Kind 'Web part page + list view' -Url (ConvertTo-AbsoluteUrl $s2Url))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/Shared Documents/Seed-WebPartPage.aspx", 'S2 upload web part page and add a SeedTasks list view web part')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                Add-PnPFile -Folder 'Shared Documents' -FileName 'Seed-WebPartPage.aspx' -Content (Get-SeedContent 's2-webpartpage.aspx') -Connection $siteConn | Out-Null
                $seedList = Get-PnPList -Identity 'SeedTasks' -Connection $siteConn
                $listId = $seedList.Id.ToString()
                $lvXml = (Get-SeedContent 's2-xsltlistview.webpart').Replace('{{LIST_ID_BRACED}}', '{' + $listId.ToUpperInvariant() + '}').Replace('{{LIST_ID}}', $listId)
                Add-PnPWebPartToWebPartPage -ServerRelativePageUrl $s2Url -Xml $lvXml -ZoneId 'Main' -ZoneIndex 0 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S2' -Kind 'Web part page + list view' -ServerRelativeUrl $s2Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S2 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S2' -Kind 'Web part page + list view' -ServerRelativeUrl $s2Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S2' -Kind 'Web part page + list view' -Url "$SiteUrl/Shared Documents/Seed-WebPartPage.aspx" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S3 publishing subsite and page (WRITE) - refused on or after 2027-03-01
    # -----------------------------------------------------------------------------------------
    $pubWebFailure = $null   # set when the publishing subsite could not be created (S3 page and S12 are then skipped)
    if (-not $SkipPublishing) {
        if (-not (Test-AlreadyPresent -Type siteFeature -Value $PublishingInfrastructureFeatureId -Connection $siteConn -Step 'S3' -Kind 'Publishing infrastructure feature (site)' -Url $SiteUrl)) {
            if ($PSCmdlet.ShouldProcess($SiteUrl, "S3 activate site feature SharePoint Server Publishing Infrastructure ($PublishingInfrastructureFeatureId)")) {
                Assert-TargetSite -Connection $siteConn
                try {
                    Assert-PublishingAllowed
                    Enable-PnPFeature -Identity $PublishingInfrastructureFeatureId -Scope Site -Force -Connection $siteConn
                    Add-CreatedItem -Step 'S3' -Kind 'Publishing infrastructure feature (site)' -Url $SiteUrl -Status 'Activated' -ObjectType 'feature'
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S3 feature activation failed: $($_.Exception.Message)"
                    Add-CreatedItem -Step 'S3' -Kind 'Publishing infrastructure feature (site)' -Url $SiteUrl -Status "Failed: $($_.Exception.Message)"
                }
            }
        }
        if (-not (Test-AlreadyPresent -Type web -Value "$SiteServerRelativeUrl/publishing" -Connection $siteConn -Step 'S3' -Kind 'Publishing subsite' -Url "$SiteUrl/publishing")) {
            if ($PSCmdlet.ShouldProcess("$SiteUrl/publishing", 'S3 create publishing subsite (CMSPUBLISHING#0)')) {
                Assert-TargetSite -Connection $siteConn
                try {
                    Assert-PublishingAllowed
                    $pubWeb = New-PnPWeb -Title 'Seed publishing' -Url 'publishing' -Template 'CMSPUBLISHING#0' -Locale $Lcid -Connection $siteConn
                    $pubWebId = $null
                    if ($null -ne $pubWeb) {
                        $pubWebId = "$($pubWeb.Id)"
                    }
                    Add-CreatedItem -Step 'S3' -Kind 'Publishing subsite' -Url "$SiteUrl/publishing" -Status 'Created' -ObjectType 'web' -ServerRelativeUrl "$SiteServerRelativeUrl/publishing" -WebUrl "$SiteUrl/publishing" -Details @{ WebId = $pubWebId }
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S3 subsite failed: $($_.Exception.Message)"
                    $pubWebFailure = $_.Exception.Message
                    Add-CreatedItem -Step 'S3' -Kind 'Publishing subsite' -Url "$SiteUrl/publishing" -Status "Failed: $($_.Exception.Message)"
                }
            }
        }
        if ($null -ne $pubWebFailure) {
            Write-Warning "S3 page skipped: the publishing subsite was not created."
            Add-CreatedItem -Step 'S3' -Kind 'Publishing page (ArticleLeft)' -Url "$SiteUrl/publishing/Pages/Seed-Publishing.aspx" -Status "Skipped: publishing subsite not created ($pubWebFailure)"
        }
        elseif ($PSCmdlet.ShouldProcess("$SiteUrl/publishing/Pages/Seed-Publishing.aspx", 'S3 create publishing page (ArticleLeft)')) {
            try {
                Assert-PublishingAllowed
                $pubConn = Connect-SeedSite -Url "$SiteUrl/publishing"
                Assert-TargetSite -Connection $pubConn
                if (-not (Test-AlreadyPresent -Type file -Value $s3Url -Connection $pubConn -Step 'S3' -Kind 'Publishing page (ArticleLeft)' -Url (ConvertTo-AbsoluteUrl $s3Url))) {
                    Add-PnPPublishingPage -PageName 'Seed-Publishing' -PageTemplateName 'ArticleLeft' -Title 'Seed publishing page' -Publish -Connection $pubConn
                    Add-FileItem -Step 'S3' -Kind 'Publishing page (ArticleLeft)' -ServerRelativeUrl $s3Url -Connection $pubConn -Status 'Created'
                }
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
    $blogWebFailure = $null   # set when the blog subsite could not be created (the post is then skipped)
    if (-not $SkipBlog) {
        $blogExisted = Test-AlreadyPresent -Type web -Value "$SiteServerRelativeUrl/blog" -Connection $siteConn -Step 'S4' -Kind 'Blog subsite and post' -Url "$SiteUrl/blog"
        if (-not $blogExisted) {
            if ($PSCmdlet.ShouldProcess("$SiteUrl/blog", 'S4 create blog subsite (BLOG#0)')) {
                Assert-TargetSite -Connection $siteConn
                try {
                    $blogWeb = New-PnPWeb -Title 'Seed blog' -Url 'blog' -Template 'BLOG#0' -Locale $Lcid -Connection $siteConn
                    $blogWebId = $null
                    if ($null -ne $blogWeb) {
                        $blogWebId = "$($blogWeb.Id)"
                    }
                    Add-CreatedItem -Step 'S4' -Kind 'Blog subsite' -Url "$SiteUrl/blog" -Status 'Created' -ObjectType 'web' -ServerRelativeUrl "$SiteServerRelativeUrl/blog" -WebUrl "$SiteUrl/blog" -Details @{ WebId = $blogWebId }
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S4 subsite failed: $($_.Exception.Message)"
                    $blogWebFailure = $_.Exception.Message
                    Add-CreatedItem -Step 'S4' -Kind 'Blog subsite' -Url "$SiteUrl/blog" -Status "Failed: $($_.Exception.Message)"
                }
            }
            if ($null -ne $blogWebFailure) {
                Write-Warning "S4 post skipped: the blog subsite was not created."
                Add-CreatedItem -Step 'S4' -Kind 'Blog post' -Url "$SiteUrl/blog/Lists/Posts" -Status "Skipped: blog subsite not created ($blogWebFailure)"
            }
            elseif ($PSCmdlet.ShouldProcess("$SiteUrl/blog/Lists/Posts", 'S4 add blog post "Seed blog post"')) {
                try {
                    $blogConn = Connect-SeedSite -Url "$SiteUrl/blog"
                    Assert-TargetSite -Connection $blogConn
                    $post = Add-PnPListItem -List 'Posts' -Values @{ Title = 'Seed blog post'; Body = (Get-SeedContent 's4-blog-post-body.html') } -Connection $blogConn
                    $postId = $null
                    if ($null -ne $post) {
                        $postId = $post.Id
                    }
                    Add-CreatedItem -Step 'S4' -Kind 'Blog post' -Url "$SiteUrl/blog/Lists/Posts" -Status 'Created' -ObjectType 'listItem' -WebUrl "$SiteUrl/blog" -Details @{ ListTitle = 'Posts'; ListItemId = $postId }
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S4 post failed: $($_.Exception.Message)"
                    Add-CreatedItem -Step 'S4' -Kind 'Blog post' -Url "$SiteUrl/blog/Lists/Posts" -Status "Failed: $($_.Exception.Message)"
                }
            }
        }
    }
    else {
        Write-Host 'S4 blog skipped (-SkipBlog).'
    }

    # -----------------------------------------------------------------------------------------
    # S5 Script Editor web part with static HTML/JS (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s5Url -Connection $siteConn -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -Url (ConvertTo-AbsoluteUrl $s5Url))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-ScriptStatic.aspx", 'S5 create wiki page with a static Script Editor web part')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                $s5Xml = (Get-SeedContent 'scripteditor.webpart').Replace('{{TITLE}}', 'Seed static script').Replace('{{CONTENT}}', (ConvertTo-XmlText (Get-SeedContent 's5-script-static.html')))
                Add-PnPWikiPage -ServerRelativePageUrl $s5Url -Layout OneColumn -Connection $siteConn | Out-Null
                Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s5Url -Xml $s5Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -ServerRelativeUrl $s5Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S5 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -ServerRelativeUrl $s5Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S5' -Kind 'Wiki page + Script Editor (static)' -Url "$SiteUrl/SitePages/Seed-ScriptStatic.aspx" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S6 Script Editor web part calling SharePoint REST (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s6Url -Connection $siteConn -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -Url (ConvertTo-AbsoluteUrl $s6Url))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-ScriptRest.aspx", 'S6 create wiki page with a Script Editor web part that reads SeedTasks via REST')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                $s6Html = (Get-SeedContent 's6-script-rest.html').Replace('{{SITE_SERVER_RELATIVE_URL}}', $SiteServerRelativeUrl)
                $s6Xml = (Get-SeedContent 'scripteditor.webpart').Replace('{{TITLE}}', 'Seed REST script').Replace('{{CONTENT}}', (ConvertTo-XmlText $s6Html))
                Add-PnPWikiPage -ServerRelativePageUrl $s6Url -Layout OneColumn -Connection $siteConn | Out-Null
                Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s6Url -Xml $s6Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -ServerRelativeUrl $s6Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S6 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -ServerRelativeUrl $s6Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S6' -Kind 'Wiki page + Script Editor (REST)' -Url "$SiteUrl/SitePages/Seed-ScriptRest.aspx" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S7 Content Editor web part linked to SiteAssets/seed-cewp.html (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s7HtmlUrl -Connection $siteConn -Step 'S7' -Kind 'Linked HTML file (jQuery)' -Url (ConvertTo-AbsoluteUrl $s7HtmlUrl))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/SiteAssets/seed-cewp.html", 'S7 upload seed-cewp.html to Site Assets (creates the library if missing)')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                $assets = Get-PnPList -Identity 'Site Assets' -Connection $siteConn -ErrorAction SilentlyContinue
                if ($null -eq $assets) {
                    New-PnPList -Title 'Site Assets' -Template DocumentLibrary -Url 'SiteAssets' -Connection $siteConn | Out-Null
                    # Recorded as a setting: RESET keeps the library (other content may be added to it later).
                    Add-CreatedItem -Step 'S7' -Kind 'Site Assets library (created because missing; RESET keeps it)' -Url "$SiteUrl/SiteAssets" -Status 'Created' -ObjectType 'setting'
                }
                Add-PnPFile -Folder 'SiteAssets' -FileName 'seed-cewp.html' -Content (Get-SeedContent 's7-seed-cewp.html') -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S7' -Kind 'Linked HTML file (jQuery)' -ServerRelativeUrl $s7HtmlUrl -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S7 upload failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S7' -Kind 'Linked HTML file (jQuery)' -Url "$SiteUrl/SiteAssets/seed-cewp.html" -Status "Failed: $($_.Exception.Message)"
            }
        }
    }
    if (-not (Test-AlreadyPresent -Type file -Value $s7Url -Connection $siteConn -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -Url (ConvertTo-AbsoluteUrl $s7Url))) {
        if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/Seed-CEWP.aspx", 'S7 create wiki page with a Content Editor web part linked to seed-cewp.html')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                $s7Xml = (Get-SeedContent 's7-cewp.dwp').Replace('{{CONTENT_LINK}}', $s7HtmlUrl)
                Add-PnPWikiPage -ServerRelativePageUrl $s7Url -Layout OneColumn -Connection $siteConn | Out-Null
                Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s7Url -Xml $s7Xml -Row 1 -Column 1 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -ServerRelativeUrl $s7Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S7 page failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -ServerRelativeUrl $s7Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S7' -Kind 'Wiki page + Content Editor (ContentLink)' -Url "$SiteUrl/SitePages/Seed-CEWP.aspx" -Status "Failed: $($_.Exception.Message)"
            }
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
            $htmlUrl = "$SiteServerRelativeUrl/SitePages/$htmlName"
            if (-not (Test-AlreadyPresent -Type file -Value $htmlUrl -Connection $siteConn -Step 'S8' -Kind 'HTML page' -Url (ConvertTo-AbsoluteUrl $htmlUrl))) {
                if ($PSCmdlet.ShouldProcess("$SiteUrl/SitePages/$htmlName", "S8 upload HTML page $htmlName to Site Pages")) {
                    Assert-TargetSite -Connection $siteConn
                    try {
                        Add-PnPFile -Folder 'SitePages' -FileName $htmlName -Content (Get-SeedContent $htmlName) -Connection $siteConn | Out-Null
                        Add-FileItem -Step 'S8' -Kind 'HTML page' -ServerRelativeUrl $htmlUrl -Connection $siteConn -Status 'Created'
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

    # -----------------------------------------------------------------------------------------
    # S10 two-column wiki page (WRITE). Links to S1 and S11 (part of S15).
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s10Url -Connection $siteConn -Step 'S10' -Kind 'Wiki page (two columns)' -Url (ConvertTo-AbsoluteUrl $s10Url))) {
        if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s10Url), 'S10 create two-column wiki page with text in both columns and links to S1 and S11')) {
            Assert-TargetSite -Connection $siteConn
            try {
                $s10Html = (Get-SeedContent 's10-wiki-two-columns.html').Replace('{{S1_URL}}', $s1Url).Replace('{{S11_URL}}', $s11Url)
                Add-PnPWikiPage -ServerRelativePageUrl $s10Url -Layout TwoColumns -Connection $siteConn | Out-Null
                Set-PnPWikiPageContent -ServerRelativePageUrl $s10Url -Content $s10Html -Connection $siteConn
                Add-FileItem -Step 'S10' -Kind 'Wiki page (two columns)' -ServerRelativeUrl $s10Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S10 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S10' -Kind 'Wiki page (two columns)' -ServerRelativeUrl $s10Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S10' -Kind 'Wiki page (two columns)' -Url (ConvertTo-AbsoluteUrl $s10Url) -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S11 web part page with Header, LeftColumn and Body zones, a web part in each (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s11Url -Connection $siteConn -Step 'S11' -Kind 'Web part page (3 zones)' -Url (ConvertTo-AbsoluteUrl $s11Url))) {
        if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s11Url), 'S11 upload web part page with zones Header, LeftColumn and Body and add a web part to each')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                Add-PnPFile -Folder 'Shared Documents' -FileName 'Seed-WebPartZones.aspx' -Content (Get-SeedContent 's11-webpartpage-zones.aspx') -Connection $siteConn | Out-Null
                $headerHtml = (Get-SeedContent 's11-header-links.html').Replace('{{S1_URL}}', $s1Url).Replace('{{S10_URL}}', $s10Url)
                $headerXml = (Get-SeedContent 's11-cewp-inline.dwp').Replace('{{TITLE}}', 'Seed header links').Replace('{{CONTENT}}', (ConvertTo-XmlText $headerHtml))
                $bodyXml = (Get-SeedContent 's11-cewp-inline.dwp').Replace('{{TITLE}}', 'Seed body text').Replace('{{CONTENT}}', (ConvertTo-XmlText (Get-SeedContent 's11-body.html')))
                $s11List = Get-PnPList -Identity 'SeedTasks' -Connection $siteConn
                $s11ListId = $s11List.Id.ToString()
                $s11LvXml = (Get-SeedContent 's2-xsltlistview.webpart').Replace('{{LIST_ID_BRACED}}', '{' + $s11ListId.ToUpperInvariant() + '}').Replace('{{LIST_ID}}', $s11ListId)
                Add-PnPWebPartToWebPartPage -ServerRelativePageUrl $s11Url -Xml $headerXml -ZoneId 'Header' -ZoneIndex 0 -Connection $siteConn | Out-Null
                Add-PnPWebPartToWebPartPage -ServerRelativePageUrl $s11Url -Xml $s11LvXml -ZoneId 'LeftColumn' -ZoneIndex 0 -Connection $siteConn | Out-Null
                Add-PnPWebPartToWebPartPage -ServerRelativePageUrl $s11Url -Xml $bodyXml -ZoneId 'Body' -ZoneIndex 0 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S11' -Kind 'Web part page (3 zones)' -ServerRelativeUrl $s11Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S11 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S11' -Kind 'Web part page (3 zones)' -ServerRelativeUrl $s11Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S11' -Kind 'Web part page (3 zones)' -Url (ConvertTo-AbsoluteUrl $s11Url) -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S12 publishing page with page fields set (WRITE) - refused on or after 2027-03-01
    # -----------------------------------------------------------------------------------------
    if (-not $SkipPublishing -and $null -ne $pubWebFailure) {
        Write-Warning "S12 skipped: the publishing subsite was not created."
        Add-CreatedItem -Step 'S12' -Kind 'Publishing page with fields (ArticleLeft)' -Url (ConvertTo-AbsoluteUrl $s12Url) -Status "Skipped: publishing subsite not created ($pubWebFailure)"
    }
    elseif (-not $SkipPublishing) {
        if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s12Url), 'S12 create publishing page (ArticleLeft) and set Title, PublishingPageContent, PublishingRollupImage and ArticleByLine')) {
            try {
                Assert-PublishingAllowed
                $pub12Conn = Connect-SeedSite -Url "$SiteUrl/publishing"
                Assert-TargetSite -Connection $pub12Conn
                if (-not (Test-AlreadyPresent -Type file -Value $s12Url -Connection $pub12Conn -Step 'S12' -Kind 'Publishing page with fields (ArticleLeft)' -Url (ConvertTo-AbsoluteUrl $s12Url))) {
                    Assert-PublishingAllowed
                    Add-PnPPublishingPage -PageName 'Seed-PublishingFields' -PageTemplateName 'ArticleLeft' -Title 'Seed publishing page with fields' -Connection $pub12Conn
                    $s12Item = Get-PnPFile -Url $s12Url -AsListItem -ThrowExceptionIfFileNotFound -Connection $pub12Conn
                    $s12Values = @{
                        Title = 'Seed publishing page with fields'
                        PublishingPageContent = (Get-SeedContent 's12-publishing-content.html')
                        PublishingRollupImage = '<img alt="Seed rollup image" src="/_layouts/15/images/siteIcon.png" />'
                        ArticleByLine = 'Seed byline'
                    }
                    Set-PnPListItem -List 'Pages' -Identity $s12Item.Id -Values $s12Values -Connection $pub12Conn | Out-Null
                    Set-PnPFileCheckedIn -Url $s12Url -CheckInType MajorCheckIn -Comment 'Seed S12' -Approve -Connection $pub12Conn
                    Add-FileItem -Step 'S12' -Kind 'Publishing page with fields (ArticleLeft)' -ServerRelativeUrl $s12Url -Connection $pub12Conn -Status 'Created'
                }
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S12 failed: $($_.Exception.Message)"
                if ($null -ne (Get-Variable -Name pub12Conn -ValueOnly -ErrorAction SilentlyContinue)) {
                    Add-FileItem -Step 'S12' -Kind 'Publishing page with fields (ArticleLeft)' -ServerRelativeUrl $s12Url -Connection $pub12Conn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                }
                Add-CreatedItem -Step 'S12' -Kind 'Publishing page with fields (ArticleLeft)' -Url (ConvertTo-AbsoluteUrl $s12Url) -Status "Failed: $($_.Exception.Message)"
            }
        }
    }
    else {
        Write-Host 'S12 publishing page skipped (-SkipPublishing).'
    }

    # -----------------------------------------------------------------------------------------
    # S13 wiki page with a web part that PnP does not transform (XmlWebPart, FINDINGS F-09) (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s13Url -Connection $siteConn -Step 'S13' -Kind 'Wiki page + XML web part (not transformed)' -Url (ConvertTo-AbsoluteUrl $s13Url))) {
        if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s13Url), 'S13 create wiki page with an XML web part (not transformed by PnP)')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Assert-CustomScriptWindow
                Add-PnPWikiPage -ServerRelativePageUrl $s13Url -Layout OneColumn -Connection $siteConn | Out-Null
                Add-PnPWebPartToWikiPage -ServerRelativePageUrl $s13Url -Xml (Get-SeedContent 's13-xml.dwp') -Row 1 -Column 1 -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S13' -Kind 'Wiki page + XML web part (not transformed)' -ServerRelativeUrl $s13Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S13 failed: $($_.Exception.Message)"
                Add-FileItem -Step 'S13' -Kind 'Wiki page + XML web part (not transformed)' -ServerRelativeUrl $s13Url -Connection $siteConn -Status "Created (incomplete): $($_.Exception.Message)" -OnlyIfPresent
                Add-CreatedItem -Step 'S13' -Kind 'Wiki page + XML web part (not transformed)' -Url (ConvertTo-AbsoluteUrl $s13Url) -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S14 empty wiki page linked from S1 (S15) and from Quick Launch (WRITE)
    # -----------------------------------------------------------------------------------------
    if (-not (Test-AlreadyPresent -Type file -Value $s14Url -Connection $siteConn -Step 'S14' -Kind 'Empty wiki page (linked)' -Url (ConvertTo-AbsoluteUrl $s14Url))) {
        if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s14Url), 'S14 create an empty wiki page (layout only, no text)')) {
            Assert-TargetSite -Connection $siteConn
            try {
                Add-PnPWikiPage -ServerRelativePageUrl $s14Url -Layout OneColumn -Connection $siteConn | Out-Null
                Add-FileItem -Step 'S14' -Kind 'Empty wiki page (linked)' -ServerRelativeUrl $s14Url -Connection $siteConn -Status 'Created'
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S14 page failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S14' -Kind 'Empty wiki page (linked)' -Url (ConvertTo-AbsoluteUrl $s14Url) -Status "Failed: $($_.Exception.Message)"
            }
        }
    }
    if (-not (Test-AlreadyPresent -Type navigationNode -Value $s14NavTitle -Connection $siteConn -Step 'S14' -Kind 'Quick Launch link to the empty page' -Url $SiteUrl)) {
        if ($PSCmdlet.ShouldProcess($SiteUrl, "S14 add Quick Launch link '$s14NavTitle' to $s14Url on the seed site")) {
            Assert-TargetSite -Connection $siteConn
            try {
                $navNode = Add-PnPNavigationNode -Location QuickLaunch -Title $s14NavTitle -Url $s14Url -Connection $siteConn
                $navNodeId = $null
                if ($null -ne $navNode) {
                    $navNodeId = $navNode.Id
                }
                Add-CreatedItem -Step 'S14' -Kind 'Quick Launch link to the empty page' -Url $SiteUrl -Status 'Created' -ObjectType 'navigationNode' -WebUrl $SiteUrl -Details @{ NavigationNodeId = $navNodeId; NavigationTitle = $s14NavTitle }
            }
            catch {
                if (Test-SafetyStop $_) { throw }
                Write-Warning "S14 navigation link failed: $($_.Exception.Message)"
                Add-CreatedItem -Step 'S14' -Kind 'Quick Launch link to the empty page' -Url $SiteUrl -Status "Failed: $($_.Exception.Message)"
            }
        }
    }

    # S14 (optional) empty welcome page. Seed site only; default OFF.
    if ($SetEmptyWelcomePage) {
        if (-not (Test-AlreadyPresent -Type file -Value $s14WelcomeUrl -Connection $siteConn -Step 'S14' -Kind 'Empty wiki page (welcome page)' -Url (ConvertTo-AbsoluteUrl $s14WelcomeUrl))) {
            if ($PSCmdlet.ShouldProcess($SiteUrl, 'S14 create Seed-EmptyWelcome.aspx and make it the welcome page of the SEED site (previous welcome page recorded for RESET)')) {
                Assert-TargetSite -Connection $siteConn
                try {
                    $previousHome = "$(Get-PnPHomePage -Connection $siteConn)"
                    Add-PnPWikiPage -ServerRelativePageUrl $s14WelcomeUrl -Layout OneColumn -Connection $siteConn | Out-Null
                    Add-FileItem -Step 'S14' -Kind 'Empty wiki page (welcome page)' -ServerRelativeUrl $s14WelcomeUrl -Connection $siteConn -Status 'Created'
                    Set-PnPHomePage -RootFolderRelativeUrl 'SitePages/Seed-EmptyWelcome.aspx' -Connection $siteConn
                    Add-CreatedItem -Step 'S14' -Kind 'Seed site welcome page changed' -Url $SiteUrl -Status 'Set' -ObjectType 'homePage' -WebUrl $SiteUrl -Details @{ PreviousHomePage = $previousHome; NewHomePage = 'SitePages/Seed-EmptyWelcome.aspx' }
                }
                catch {
                    if (Test-SafetyStop $_) { throw }
                    Write-Warning "S14 welcome page failed: $($_.Exception.Message)"
                    Add-CreatedItem -Step 'S14' -Kind 'Empty wiki page (welcome page)' -Url (ConvertTo-AbsoluteUrl $s14WelcomeUrl) -Status "Failed: $($_.Exception.Message)"
                }
            }
        }
    }

    # -----------------------------------------------------------------------------------------
    # S15 links between pages (WRITE): S1 gains links to S10, S11 and S14. S10 and S11 already
    # link back (their content above). Only rewrites S1 when S1 exists on the seed site.
    # -----------------------------------------------------------------------------------------
    if ($PSCmdlet.ShouldProcess((ConvertTo-AbsoluteUrl $s1Url), 'S15 rewrite S1 content with links to S10, S11 and S14')) {
        Assert-TargetSite -Connection $siteConn
        try {
            if ($null -eq (Get-SeedFileState -Connection $siteConn -ServerRelativeUrl $s1Url)) {
                Write-Warning 'S15 skipped: S1 (Seed-Wiki.aspx) does not exist on the seed site.'
                Add-CreatedItem -Step 'S15' -Kind 'Links S1 -> S10, S11, S14' -Url (ConvertTo-AbsoluteUrl $s1Url) -Status 'Skipped: S1 missing'
            }
            else {
                $s15Links = (Get-SeedContent 's15-s1-links.html').Replace('{{S10_URL}}', $s10Url).Replace('{{S11_URL}}', $s11Url).Replace('{{S14_URL}}', $s14Url)
                Set-PnPWikiPageContent -ServerRelativePageUrl $s1Url -Content ((Get-SeedContent 's1-wiki-content.html') + $s15Links) -Connection $siteConn
                Add-CreatedItem -Step 'S15' -Kind 'Links S1 -> S10, S11, S14 (S1 content rewritten)' -Url (ConvertTo-AbsoluteUrl $s1Url) -Status 'Set' -ObjectType 'contentUpdate' -ServerRelativeUrl $s1Url -WebUrl $SiteUrl
            }
        }
        catch {
            if (Test-SafetyStop $_) { throw }
            Write-Warning "S15 failed: $($_.Exception.Message)"
            Add-CreatedItem -Step 'S15' -Kind 'Links S1 -> S10, S11, S14' -Url (ConvertTo-AbsoluteUrl $s1Url) -Status "Failed: $($_.Exception.Message)"
        }
    }
}
finally {
    # -----------------------------------------------------------------------------------------
    # Restore "custom script not allowed" on the seed site (WRITE) - runs even if a step failed.
    # Lowest-risk default: do not leave custom script open for up to 24 hours.
    # -----------------------------------------------------------------------------------------
    if (($customScriptChangedThisRun -or $WhatIfPreference) -and -not $LeaveCustomScriptEnabled) {
        if ($PSCmdlet.ShouldProcess($SiteUrl, 'Set custom script back to not allowed on this site')) {
            Assert-AdminTarget -Connection $adminConn -Identity $SiteUrl
            Set-PnPTenantSite -Identity $SiteUrl -DenyAddAndCustomizePages -Wait -Connection $adminConn
            Add-CreatedItem -Step 'Script' -Kind 'Custom script blocked again' -Url $SiteUrl -Status 'Set' -ObjectType 'setting'
            $customScriptRestored = $true
        }
    }
    # Warn whenever custom script was opened in this run and not closed again (declined prompt or opt-out).
    if ($customScriptChangedThisRun -and -not $customScriptRestored) {
        Write-Warning "Custom script is still allowed on $SiteUrl. Microsoft resets it within 24 hours."
    }

    # -----------------------------------------------------------------------------------------
    # Summary and manifest (local file) - written even if a step failed, so RESET can clean up.
    # -----------------------------------------------------------------------------------------
    Write-Host ''
    Write-Host 'Summary of seed items' -ForegroundColor Cyan
    $script:Created | Select-Object Step, Kind, ObjectType, Status, Url | Format-Table -AutoSize -Wrap | Out-Host

    $manifestPath = Join-Path (Get-Location) ("seed-manifest-$SiteName-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.local.json')
    if ($PSCmdlet.ShouldProcess($manifestPath, 'Write local JSON seed manifest of created items')) {
        $manifest = [ordered]@{
            schema = $ManifestSchema
            manifestVersion = 2
            script = 'scripts/SEED-TEST-SITE.ps1'
            seedRunId = $SeedRunId
            createdUtc = (Get-Date).ToUniversalTime().ToString('o')
            siteUrl = $SiteUrl
            siteServerRelativeUrl = $SiteServerRelativeUrl
            seedMarker = $SeedMarker
            siteCreatedBySeed = $true
            siteCreatedThisRun = $siteCreated
            existingSeedSite = [bool]$ExistingSeedSite
            skipPublishing = [bool]$SkipPublishing
            skipBlog = [bool]$SkipBlog
            setEmptyWelcomePage = [bool]$SetEmptyWelcomePage
            customScriptRestored = $customScriptRestored
            label = 'keep in-tenant'
            items = @($script:Created)
        }
        $manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding utf8
        Write-Host "Seed manifest written: $manifestPath (needed by scripts/RESET-SEED-SITE.ps1; keep it outside the repository)"
    }
}

Write-Host ''
Write-Host 'Remove only the seeded content (WRITE, recycle bin): scripts/RESET-SEED-SITE.ps1 -SiteUrl <seed site> -ManifestPath <manifest> -ClientId <id> -WhatIf' -ForegroundColor Yellow
Write-Host 'Clean-up when you no longer need the seed site (WRITE - deletes the whole site; NOT run by this script):' -ForegroundColor Yellow
Write-Host "  # Connect-PnPOnline -Url '$AdminUrl' -Interactive -ClientId '$ClientId'"
Write-Host "  # Remove-PnPTenantSite -Url '$SiteUrl'"
# Remove-PnPTenantSite -Url $SiteUrl -Connection $adminConn   # intentionally commented out; never executed
