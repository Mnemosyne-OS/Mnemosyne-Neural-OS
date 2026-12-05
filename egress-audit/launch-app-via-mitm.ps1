# Mnemosyne OS egress audit kit (see AGENT-AUDIT.md next to this file).
# Starts Mnemosyne OS with its Node side pointed at a local mitmproxy and trusting
# mitmproxy's certificate, for THIS launch only. Nothing changes in Windows: no
# system proxy, no certificate store. Close the app first; this starts a new one.
#
#   Installed app (default):  pwsh -File launch-app-via-mitm.ps1
#   Other install path:       pwsh -File launch-app-via-mitm.ps1 -Exe 'D:\Apps\MnemosyneOS\MnemosyneOS.exe'
#   Development checkout:     pwsh -File launch-app-via-mitm.ps1 -DevRepo 'C:\path\to\the\monorepo'
#
# Electron's Node `fetch` ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set:
# measured on 2026-12-01 with Electron 43.8.3 (Node 24.22.0). Chromium's own network
# stack ignores both variables, and so do raw TLS sockets (mail over IMAP, FTP).
# Side effects while it runs: Python sidecars and git also read HTTPS_PROXY and do
# not trust this certificate, so a model download or a git fetch fails.
param(
  [string]$Exe = (Join-Path $env:LOCALAPPDATA 'Programs\MnemosyneOS\MnemosyneOS.exe'),
  [string]$DevRepo = '',
  [string]$Proxy = 'http://127.0.0.1:8080'
)
$ca = Join-Path $env:USERPROFILE '.mitmproxy\mitmproxy-ca-cert.pem'
if (-not (Test-Path $ca)) {
  Write-Host "mitmproxy certificate missing: $ca. Run mitmdump once to create it."
  exit 1
}
$env:HTTP_PROXY = $Proxy
$env:HTTPS_PROXY = $Proxy
$env:NO_PROXY = 'localhost,127.0.0.1,::1'
$env:NODE_USE_ENV_PROXY = '1'
$env:NODE_EXTRA_CA_CERTS = $ca
if ($DevRepo) {
  Set-Location $DevRepo
  pnpm --filter @mnemosyne-workspace/infinity-edition run dev:win
} else {
  if (-not (Test-Path $Exe)) { Write-Host "App not found: $Exe. Pass -Exe with its path."; exit 1 }
  # The variables above are inherited by the child process only.
  & $Exe
}
