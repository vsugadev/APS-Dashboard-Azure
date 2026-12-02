<#
.SYNOPSIS
  READ-ONLY health and security check of the Azure APS Dashboard (v0.27.0). Changes NOTHING.
  Never prints a secret or a setting's value — only setting NAMES, statuses, versions, the SQL server / database names (not
  secret), firewall rule ranges and retention days.

  Checks (docs/MIGRATION_RUNBOOK.md items 1-2):
   1. Running version (https://<app>/healthz) — must be the version you pushed.
   2. Key Vault references — every one must say Resolved (headmaster-emails, role-permissions-json ...).
   3. App settings present (names only) for the migration switches: TABLES_OWNER, DB_COPY, DB_READS, AZURE_TIMED_JOBS ...
   4. Web app: Always On, HTTP/2, ARR affinity (performance, docs/PERFORMANCE.md).
   5. Azure SQL: firewall rules (remove the ones you do not recognise in the portal), short-term backup retention (days),
      long-term retention policy.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\azure-health-check.ps1
#>
[CmdletBinding()]
param(
  [string]$ResourceGroup = 'rg-aps-dashboard',
  [string]$AppName = 'aps-dashboard-ap'
)
$ErrorActionPreference = 'Stop'

function Invoke-Az {
  $errFile = [System.IO.Path]::GetTempFileName()
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = & az @args 2> $errFile; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $old }
  $errText = (Get-Content -Raw -ErrorAction SilentlyContinue $errFile); Remove-Item $errFile -ErrorAction SilentlyContinue
  if ($code -ne 0) { throw ('az ' + $args[0] + ' ' + $args[1] + ' failed: ' + $errText) }
  return $out
}
function Line([string]$label, [string]$value, [string]$color = 'Gray') { Write-Host ('  ' + $label.PadRight(34) + $value) -ForegroundColor $color }
function Ok([bool]$good) { if ($good) { 'Green' } else { 'Yellow' } }

if (-not (Get-Command az -ErrorAction SilentlyContinue)) { throw 'Azure CLI (az) not found. Install it and run az login first.' }
$appId = ((Invoke-Az webapp show -g $ResourceGroup -n $AppName --query id -o tsv) -join '').Trim()
$hostName = ((Invoke-Az webapp show -g $ResourceGroup -n $AppName --query defaultHostName -o tsv) -join '').Trim()
Write-Host "APS Dashboard (Azure) health check — $AppName (read-only)" -ForegroundColor Cyan

# 1. version
Write-Host ''; Write-Host '1. Running version' -ForegroundColor Yellow
try { $h = Invoke-RestMethod -Uri ("https://" + $hostName + "/healthz") -TimeoutSec 30; Line 'healthz' ('ok=' + $h.ok + ', version ' + $h.version) (Ok ([bool]$h.ok)) }
catch { Line 'healthz' ('NOT answering: ' + $_.Exception.Message) 'Red' }

# 2. Key Vault references
Write-Host ''; Write-Host '2. Key Vault references (each must be Resolved)' -ForegroundColor Yellow
$refs = Invoke-Az rest --method get --uri ("https://management.azure.com" + $appId + "/config/configreferences/appsettings?api-version=2022-03-01") --query "value[].[name, properties.status]" -o tsv
foreach ($r in $refs) { $p = "$r" -split "`t"; Line $p[0] $p[1] (Ok ($p[1] -eq 'Resolved')) }

# 3. migration switches (names only — values are never printed)
Write-Host ''; Write-Host '3. Migration switches (set / not set — values not shown)' -ForegroundColor Yellow
$names = @(Invoke-Az webapp config appsettings list -g $ResourceGroup -n $AppName --query "[].name" -o tsv | ForEach-Object { "$_".Trim() })
foreach ($n in 'TABLES_OWNER', 'TABLES_CHECK_SECONDS', 'DB_COPY', 'DB_READS', 'RECONCILE_HOURS', 'AZURE_JOBS', 'AZURE_TIMED_JOBS', 'AZURE_MAIL', 'AZURE_MAIL_JOBS', 'SC_OWNER', 'CHAT_OWNER', 'PERF_CACHE_SECONDS', 'SQL_SERVER', 'SQL_DATABASE') {
  Line $n ($(if ($names -contains $n) { 'set' } else { 'not set' })) ($(if ($names -contains $n) { 'Green' } else { 'Gray' }))
}

# 4. web app performance settings
Write-Host ''; Write-Host '4. Web app settings (performance)' -ForegroundColor Yellow
$cfg = (Invoke-Az webapp config show -g $ResourceGroup -n $AppName --query "{alwaysOn:alwaysOn, http20:http20Enabled}" -o json) -join '' | ConvertFrom-Json
$arr = ((Invoke-Az webapp show -g $ResourceGroup -n $AppName --query clientAffinityEnabled -o tsv) -join '').Trim()
Line 'Always On' ([string]$cfg.alwaysOn) (Ok ([bool]$cfg.alwaysOn))
Line 'HTTP 2.0' ([string]$cfg.http20) (Ok ([bool]$cfg.http20))
Line 'ARR affinity (should be false)' $arr (Ok ($arr -eq 'false'))

# 5. Azure SQL
Write-Host ''; Write-Host '5. Azure SQL (firewall, backups)' -ForegroundColor Yellow
$sqlHost = ((Invoke-Az webapp config appsettings list -g $ResourceGroup -n $AppName --query "[?name=='SQL_SERVER'].value | [0]" -o tsv) -join '').Trim()
$dbName = ((Invoke-Az webapp config appsettings list -g $ResourceGroup -n $AppName --query "[?name=='SQL_DATABASE'].value | [0]" -o tsv) -join '').Trim()
if (-not $sqlHost -or $sqlHost -match '^@Microsoft') { Line 'SQL_SERVER' 'not a plain host name — skipped' 'Yellow' }
else {
  $server = $sqlHost.Split('.')[0]
  $sqlRg = ((Invoke-Az sql server list --query "[?name=='$server'].resourceGroup | [0]" -o tsv) -join '').Trim()
  Line 'Server / database' ($server + ' / ' + $dbName)
  $rules = Invoke-Az sql server firewall-rule list -g $sqlRg -s $server --query "[].[name, startIpAddress, endIpAddress]" -o tsv
  if (-not $rules) { Line 'Firewall rules' 'none' 'Green' }
  foreach ($r in $rules) { $p = "$r" -split "`t"; $azure = ($p[1] -eq '0.0.0.0' -and $p[2] -eq '0.0.0.0'); Line ('rule ' + $p[0]) ($p[1] + ' - ' + $p[2] + $(if ($azure) { '  (Allow Azure services)' } else { '' })) ($(if ($azure) { 'Green' } else { 'Yellow' })) }
  Write-Host '    Yellow rules: keep only the admin IPs you added on purpose — remove the others in the portal (SQL server → Networking).' -ForegroundColor DarkGray
  try { $days = ((Invoke-Az sql db str-policy show -g $sqlRg -s $server -n $dbName --query retentionDays -o tsv) -join '').Trim(); Line 'Point-in-time restore (days)' $days (Ok ([int]$days -ge 7)) }
  catch { Line 'Point-in-time restore' ('could not read: ' + $_.Exception.Message.Split("`n")[0]) 'Yellow' }
  try { $ltr = (Invoke-Az sql db ltr-policy show -g $sqlRg -s $server -n $dbName --query "{weekly:weeklyRetention, monthly:monthlyRetention}" -o json) -join '' | ConvertFrom-Json; Line 'Long-term retention' ('weekly ' + $ltr.weekly + ', monthly ' + $ltr.monthly) }
  catch { Line 'Long-term retention' 'not available on this tier (fine for the free offer)' 'Gray' }
}
Write-Host ''
Write-Host 'Done. Nothing was changed. Yellow lines need a look; see docs/MIGRATION_RUNBOOK.md.' -ForegroundColor Cyan
