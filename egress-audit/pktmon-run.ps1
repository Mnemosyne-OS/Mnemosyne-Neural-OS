#Requires -RunAsAdministrator
# Mnemosyne OS egress audit kit (see AGENT-AUDIT.md): machine-wide packet capture with pktmon, run beside
# capture-tcp.ps1 (same -OutDir, same STOP file). Captures at the network cards
# only, first 512 bytes of each packet (enough for DNS names and the TLS server
# name), into a circular 1 GB file, then converts it to pcapng for pcap_egress.py.
# Needs an elevated PowerShell, which only the person can open:
#   & 'egress-audit/pktmon-run.ps1'
param(
  [string]$OutDir = (Join-Path $env:TEMP 'mnemo-egress-capture'),
  [int]$MaxMinutes = 30
)
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$etl = Join-Path $OutDir 'pktmon.etl'
$status = Join-Path $OutDir 'pktmon-status.txt'
pktmon stop *> $null
pktmon filter remove *> $null
pktmon start --capture --comp nics --pkt-size 512 --file-name $etl --file-size 1024 --log-mode circular
if ($LASTEXITCODE -ne 0) { "pktmon start failed: $LASTEXITCODE" | Set-Content $status; Write-Host 'pktmon start failed'; exit 1 }
$start = Get-Date
"capturing since $($start.ToString('HH:mm:ss'))" | Set-Content $status
Write-Host "Capture running since $($start.ToString('HH:mm:ss')). Keep this window open."
while (-not (Test-Path (Join-Path $OutDir 'STOP')) -and ((Get-Date) - $start).TotalMinutes -lt $MaxMinutes) { Start-Sleep -Seconds 1 }
pktmon stop
pktmon etl2pcap $etl --out (Join-Path $OutDir 'pktmon.pcapng')
"done $((Get-Date).ToString('HH:mm:ss'))" | Set-Content $status
Write-Host 'Capture finished. This window can be closed.'
