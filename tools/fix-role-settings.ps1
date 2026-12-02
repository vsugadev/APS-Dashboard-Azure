<#
.SYNOPSIS
  Fixes the two role-setting errors on the Azure APS Dashboard (aps-dashboard-ap). Never prints an email list or a secret value.

  1. Key Vault secret "headmaster-emails" holds "null" (not a list), so the app logs
     [Config] "HEADMASTER_EMAILS" is not a list ...
     -> rebuilt as a proper JSON list from its newest saved version that still has email addresses, WITHOUT the 10 Head Masters
        hm.munmazhalai_aps9008 ... hm.nilai8_aps9017 (they are Head Masters per class through the Room field "HM Email:").
        Any other address in that version is kept. No other address -> [] (a valid empty list).
  2. App setting ROLE_PERMISSIONS_JSON points to Key Vault secret "role-permissions-json", which does not exist
     ("Key Vault reference ... invalid Key Vault secret name that can't be found").
     -> with -RolePermissionsFile <file>: the secret is created from that file (the Apps Script Script Property
        dashboardRolePermissions_v1, a JSON object);
     -> without it: the app setting is removed after you confirm (the app then uses its default role permissions,
        which is what it already does today because the reference cannot be resolved).
  3. Reloads the Key Vault references, restarts the app and shows the status of every Key Vault reference.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\fix-role-settings.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\fix-role-settings.ps1 -RolePermissionsFile C:\Temp\role-permissions.json
  (delete C:\Temp\role-permissions.json afterwards)
#>
[CmdletBinding()]
param(
  [string]$ResourceGroup = 'rg-aps-dashboard',
  [string]$AppName = 'aps-dashboard-ap',
  [string]$VaultName = 'kv-apsdashboardapu7zau2j',
  [string]$RolePermissionsFile = ''
)
$ErrorActionPreference = 'Stop'

# az with its error text captured; never echoes command output (values) on failure, only az's own error message.
function Invoke-Az {
  $errFile = [System.IO.Path]::GetTempFileName()
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'   # Windows PowerShell 5.1: stderr from az must not stop the script by itself
  try {
    $out = & az @args 2> $errFile
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $old }
  $errText = (Get-Content -Raw -ErrorAction SilentlyContinue $errFile); Remove-Item $errFile -ErrorAction SilentlyContinue
  if ($code -ne 0) { throw ('az ' + $args[0] + ' ' + $args[1] + ' failed: ' + $errText) }
  return $out
}
# Email addresses in a secret version, read from the raw text (works for JSON, multi-line, single quotes or "null").
function Get-Emails([string]$id) {
  $raw = (Invoke-Az keyvault secret show --id $id --query value -o tsv) -join "`n"
  $list = New-Object 'System.Collections.Generic.List[string]'
  foreach ($m in [regex]::Matches([string]$raw, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')) {
    $v = $m.Value.ToLower(); if (-not $list.Contains($v)) { $list.Add($v) }
  }
  return ,($list.ToArray())   # always an array (possibly empty), never $null
}
function Set-SecretFromText([string]$name, [string]$text) {
  $tmp = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllText($tmp, $text, (New-Object System.Text.UTF8Encoding($false)))   # no BOM
    Invoke-Az keyvault secret set --vault-name $VaultName --name $name --file $tmp --encoding utf-8 --query id -o tsv | Out-Null
  } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}

if (-not (Get-Command az -ErrorAction SilentlyContinue)) { throw 'Azure CLI (az) not found. Install it and run az login first.' }
$appId = ((Invoke-Az webapp show -g $ResourceGroup -n $AppName --query id -o tsv) -join '').Trim()
Write-Host "Web app: $AppName   Key Vault: $VaultName" -ForegroundColor Cyan

# ---------- 1. headmaster-emails ----------
Write-Host ''
Write-Host '1. Key Vault secret headmaster-emails' -ForegroundColor Yellow
$hm = @('hm.munmazhalai_aps9008', 'hm.mazhalai_aps9009', 'hm.nilai1_aps9010', 'hm.nilai2_aps9011', 'hm.nilai3_aps9012',
  'hm.nilai4_aps9013', 'hm.nilai5_aps9014', 'hm.nilai6_aps9015', 'hm.nilai7_aps9016', 'hm.nilai8_aps9017') | ForEach-Object { "$_@avvaiyarpadasalai.org" }
$versions = @(Invoke-Az keyvault secret list-versions --vault-name $VaultName --name headmaster-emails --query "sort_by(@, &attributes.created)[].id" -o tsv |
  ForEach-Object { "$_".Trim() } | Where-Object { $_ })
if ($versions.Count -eq 0) { throw 'The secret headmaster-emails has no versions.' }
$source = $null; $keep = @()
foreach ($id in $versions) {
  $e = Get-Emails $id
  if ($e.Count -gt 0) { $source = $id; $keep = @($e | Where-Object { $hm -notcontains $_ }) }
}
$target = if ($keep.Count -eq 0) { '[]' } else { '[' + (($keep | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']' }
$currentRaw = ((Invoke-Az keyvault secret show --vault-name $VaultName --name headmaster-emails --query value -o tsv) -join '').Trim()
if ($currentRaw -eq $target) {
  Write-Host "  Already a valid list ($($keep.Count) email(s)). Nothing changed."
} else {
  Set-SecretFromText 'headmaster-emails' $target
  $check = Get-Emails (((Invoke-Az keyvault secret show --vault-name $VaultName --name headmaster-emails --query id -o tsv) -join '').Trim())
  Write-Host ("  Fixed: now a valid list with {0} email(s) (from {1} saved versions; the 10 Head Masters are not in it)." -f $check.Count, $versions.Count) -ForegroundColor Green
  if ($keep.Count -gt 0) { Write-Host "  Note: $($keep.Count) other address(es) stay school-wide Head Master(s). Remove them in Key Vault if that is not intended." -ForegroundColor Yellow }
}

# ---------- 2. ROLE_PERMISSIONS_JSON -> role-permissions-json ----------
Write-Host ''
Write-Host '2. App setting -> Key Vault secret role-permissions-json' -ForegroundColor Yellow
$refSettings = @(Invoke-Az webapp config appsettings list -g $ResourceGroup -n $AppName --query "[?value && contains(value, 'role-permissions-json')].name" -o tsv |
  ForEach-Object { "$_".Trim() } | Where-Object { $_ })
$secretExists = @(Invoke-Az keyvault secret list --vault-name $VaultName --query "[?name=='role-permissions-json'].name" -o tsv | Where-Object { "$_".Trim() }).Count -gt 0
if ($refSettings.Count -eq 0) {
  Write-Host '  No app setting points to role-permissions-json. Nothing to fix.'
} elseif ($secretExists -and -not $RolePermissionsFile) {
  Write-Host '  The secret exists. Nothing to fix (step 3 reloads the reference).'
} elseif ($RolePermissionsFile) {
  if (-not (Test-Path $RolePermissionsFile)) { throw "File not found: $RolePermissionsFile" }
  $text = ([System.IO.File]::ReadAllText((Resolve-Path $RolePermissionsFile))).Trim().TrimStart([char]0xFEFF)
  if (-not $text.StartsWith('{')) { throw 'The file must hold the JSON object from Script Property dashboardRolePermissions_v1 ({ ... }).' }
  try { $null = ConvertFrom-Json -InputObject $text } catch { throw 'The file is not valid JSON. Nothing was saved.' }
  Set-SecretFromText 'role-permissions-json' $text
  Write-Host '  Secret role-permissions-json created from the file (value not shown). Delete the file now.' -ForegroundColor Green
} else {
  Write-Host ("  App setting {0} points to a secret that does not exist. The app already ignores it and uses the default role permissions." -f ($refSettings -join ', '))
  Write-Host '  (To copy custom permissions from Apps Script instead, stop here and run again with -RolePermissionsFile <file>.)'
  $answer = Read-Host '  Remove that app setting now? Behaviour stays the same and the error goes away. [y/N]'
  if ($answer -match '^(y|yes)$') {
    Invoke-Az webapp config appsettings delete -g $ResourceGroup -n $AppName --setting-names @refSettings -o none | Out-Null
    Write-Host ("  Removed app setting {0}." -f ($refSettings -join ', ')) -ForegroundColor Green
  } else { Write-Host '  Left unchanged.' }
}

# ---------- 3. reload Key Vault references, restart, show status ----------
Write-Host ''
Write-Host '3. Reload Key Vault references and restart' -ForegroundColor Yellow
Invoke-Az rest --method post --uri ("https://management.azure.com" + $appId + "/config/configreferences/appsettings/refresh?api-version=2022-03-01") -o none | Out-Null
Invoke-Az webapp restart -g $ResourceGroup -n $AppName -o none | Out-Null
Start-Sleep -Seconds 20
Write-Host '  Key Vault reference status (name, status):'
Invoke-Az rest --method get --uri ("https://management.azure.com" + $appId + "/config/configreferences/appsettings?api-version=2022-03-01") `
  --query "value[].[name, properties.status]" -o tsv | ForEach-Object { '    ' + ($_ -replace "`t", '  ') }
Write-Host ''
Write-Host 'Done. Every line above should say Resolved. In the log stream there should be no [Config] "HEADMASTER_EMAILS" ... line after the restart.' -ForegroundColor Cyan
Write-Host 'Apps Script: in Script Property HEADMASTER_EMAILS, remove the same 10 Head Masters too (keep the JSON list form, [] if empty).'
