# Mnemosyne OS egress audit kit (see AGENT-AUDIT.md next to this file):
# per-process egress capture without admin rights.
# Polls the TCP table for the Mnemosyne OS process tree (the app's root process +
# every descendant: Python sidecars, llama-server, git, docker...). Records EVERY new
# connection, keyed by its local port, plus listening ports and the app's UDP
# sockets. Names come from the DNS client cache, merged every 2 s: this script
# makes no lookup of its own.
# Blind spots: connections shorter than one 500 ms tick, and every request after
# the first on an already-open connection. Run pktmon beside it (pktmon-run.ps1)
# and analyse both with pcap_egress.py to close them.
# Stops when $OutDir\STOP exists, 60 s after the app is gone, or at MaxMinutes.
# Start it BEFORE the app to catch the boot traffic:
#   pwsh -NoProfile -File egress-audit/capture-tcp.ps1 -MaxMinutes 45
param(
  [string]$OutDir = (Join-Path $env:TEMP 'mnemo-egress-capture'),
  [int]$MaxMinutes = 45,
  # The installed app runs as MnemosyneOS.exe (older builds: "Mnemosyne OS.exe").
  # A development checkout runs electron.exe from a folder whose path contains
  # -DevPathMatch; leave it empty to ignore development builds.
  [string[]]$AppExe = @('MnemosyneOS.exe', 'Mnemosyne OS.exe'),
  [string]$DevPathMatch = '*_MNEMOSYNE OS*'
)
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$events = Join-Path $OutDir 'egress-events.jsonl'
$listen = Join-Path $OutDir 'egress-listen.jsonl'
$udp    = Join-Path $OutDir 'egress-udp.jsonl'
$stop   = Join-Path $OutDir 'STOP'
$status = Join-Path $OutDir 'egress-status.txt'
Remove-Item $events, $listen, $udp, $stop -ErrorAction SilentlyContinue

# The machine's own addresses, so pcap_egress.py can tell outgoing from incoming
# without carrying anyone's IPs in the repository.
@(Get-NetIPAddress -ErrorAction SilentlyContinue |
  Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notmatch '^(127\.|::1$|fe80|169\.254)' } |
  ForEach-Object { $_.IPAddress }) | ConvertTo-Json -Compress | Set-Content (Join-Path $OutDir 'egress-local-ips.json')

$seen = @{}; $seenListen = @{}; $seenUdp = @{}; $dns = @{}
$tree = @{}  # pid -> @{name; cmd}
$start = Get-Date; $lastTree = [datetime]::MinValue; $appSeenAt = $null; $goneSince = $null

function Get-AppTree {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine
  $byParent = @{}
  foreach ($p in $all) { $k = [int]$p.ParentProcessId; if (-not $byParent.ContainsKey($k)) { $byParent[$k] = @() }; $byParent[$k] += $p }
  $byId = @{}; foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }
  $isApp = {
    param($p)
    ($AppExe -contains $p.Name) -or
      ($DevPathMatch -and $p.Name -eq 'electron.exe' -and $p.ExecutablePath -like $DevPathMatch)
  }
  # The root is the app process whose parent is not itself an app process.
  $roots = $all | Where-Object { & $isApp $_ } | Where-Object {
    $parent = $byId[[int]$_.ParentProcessId]
    -not $parent -or -not (& $isApp $parent)
  }
  $result = @{}
  $queue = New-Object System.Collections.Queue
  foreach ($r in $roots) { $queue.Enqueue($r) }
  while ($queue.Count -gt 0) {
    $p = $queue.Dequeue(); $id = [int]$p.ProcessId
    if ($result.ContainsKey($id)) { continue }
    $cmd = if ($p.CommandLine) { $p.CommandLine.Substring(0, [Math]::Min(220, $p.CommandLine.Length)) } else { '' }
    $result[$id] = @{ name = $p.Name; cmd = $cmd }
    if ($byParent.ContainsKey($id)) { foreach ($c in $byParent[$id]) { $queue.Enqueue($c) } }
  }
  return $result
}

function Test-Local([string]$a) {
  return $a -match '^(127\.|0\.0\.0\.0$|::1$|::$|0:0:0:0)' -or $a -eq '::ffff:127.0.0.1'
}

while ($true) {
  $now = Get-Date
  if (Test-Path $stop) { break }
  if (($now - $start).TotalMinutes -ge $MaxMinutes) { break }
  if (($now - $lastTree).TotalSeconds -ge 2) {
    $tree = Get-AppTree; $lastTree = $now
    if ($tree.Count -gt 0) { if (-not $appSeenAt) { $appSeenAt = $now }; $goneSince = $null }
    elseif ($appSeenAt) { if (-not $goneSince) { $goneSince = $now } elseif (($now - $goneSince).TotalSeconds -ge 60) { break } }
    # DNS entries expire: merge the cache every tree refresh so boot-time names survive.
    foreach ($d in (Get-DnsClientCache -ErrorAction SilentlyContinue | Where-Object { $_.Data })) {
      $ip = "$($d.Data)"; if (-not $dns.ContainsKey($ip)) { $dns[$ip] = @{} }; $dns[$ip][$d.Entry] = 1
    }
    "running since $($start.ToString('HH:mm:ss')) | app processes: $($tree.Count) | connections: $($seen.Count) | udp sockets: $($seenUdp.Count) | listening: $($seenListen.Count)" | Set-Content $status
  }
  if ($tree.Count -gt 0) {
    $conns = Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $tree.ContainsKey([int]$_.OwningProcess) }
    foreach ($c in $conns) {
      $proc = $tree[[int]$c.OwningProcess]
      if ($c.State -eq 'Listen') {
        $k = "$($proc.name)|$($c.LocalAddress)|$($c.LocalPort)"
        if (-not $seenListen.ContainsKey($k)) {
          $seenListen[$k] = 1
          [ordered]@{ t = $now.ToString('o'); pid = $c.OwningProcess; proc = $proc.name; cmd = $proc.cmd; addr = $c.LocalAddress; port = $c.LocalPort } | ConvertTo-Json -Compress | Add-Content $listen
        }
        continue
      }
      if (Test-Local $c.RemoteAddress) { continue }
      # The local port is part of the key: on 2026-12-01 a key without it folded
      # 20 connections to the gate into one line, and 18 looked like another process's.
      $k = "$($c.OwningProcess)|$($c.LocalPort)|$($c.RemoteAddress)|$($c.RemotePort)"
      if (-not $seen.ContainsKey($k)) {
        $seen[$k] = 1
        [ordered]@{ t = $now.ToString('o'); pid = $c.OwningProcess; proc = $proc.name; cmd = $proc.cmd; remote = $c.RemoteAddress; port = $c.RemotePort; lport = $c.LocalPort; state = "$($c.State)" } | ConvertTo-Json -Compress | Add-Content $events
      }
    }
    # Windows keeps no remote side for UDP: record the app's local UDP ports so a
    # pktmon capture can attribute its UDP packets (QUIC, DNS) to a process.
    foreach ($u in (Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $tree.ContainsKey([int]$_.OwningProcess) })) {
      $k = "$($u.OwningProcess)|$($u.LocalAddress)|$($u.LocalPort)"
      if (-not $seenUdp.ContainsKey($k)) {
        $seenUdp[$k] = 1
        $proc = $tree[[int]$u.OwningProcess]
        [ordered]@{ t = $now.ToString('o'); pid = $u.OwningProcess; proc = $proc.name; cmd = $proc.cmd; addr = $u.LocalAddress; lport = $u.LocalPort } | ConvertTo-Json -Compress | Add-Content $udp
      }
    }
  }
  Start-Sleep -Milliseconds 500
}

# Name the IPs from the DNS client cache (no lookup of our own).
foreach ($d in (Get-DnsClientCache -ErrorAction SilentlyContinue | Where-Object { $_.Data })) {
  $ip = "$($d.Data)"; if (-not $dns.ContainsKey($ip)) { $dns[$ip] = @{} }; $dns[$ip][$d.Entry] = 1
}
$dnsOut = @{}; foreach ($ip in $dns.Keys) { $dnsOut[$ip] = @($dns[$ip].Keys) }
$dnsOut | ConvertTo-Json -Compress | Set-Content (Join-Path $OutDir 'egress-dns.json')
"finished $((Get-Date).ToString('HH:mm:ss')) | connections: $($seen.Count) | udp sockets: $($seenUdp.Count) | listening: $($seenListen.Count)" | Set-Content $status
