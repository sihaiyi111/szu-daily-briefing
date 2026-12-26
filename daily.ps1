# Daily entry: try trusted Edge profile first, fall back to CAS login
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$credPath = Join-Path $dir 'cred.dat'

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $nodeWrite-Output '{"ok":false,"stage":"node","msg":"node not found"}'; exit 3 }
if (-not (Test-Path $node)) { Write-Output '{"ok":false,"stage":"node","msg":"node not found"}'; exit 3 }

# 1) trusted browser profile (no captcha / MFA needed), retry on flaky network
$refreshed = $false
for ($i = 0; $i -lt 3; $i++) {
    & $node (Join-Path $dir 'browser.js') refresh
    if ($LASTEXITCODE -eq 0) { $refreshed = $true; break }
    Start-Sleep -Seconds 8
}
if ($refreshed) {
    & $node (Join-Path $dir 'digest.js')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $node (Join-Path $dir 'extra.js')
    exit $LASTEXITCODE
}

# 2) fallback: direct CAS login (campus network only)
if (-not (Test-Path $credPath)) {
    Write-Output '{"ok":false,"stage":"cred","msg":"browser refresh failed and cred.dat missing"}'
    exit 4
}
$sec = Get-Content -Raw $credPath | ConvertTo-SecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }

$parts = $plain -split "`n", 2
$env:SZU_USER = $parts[0].Trim()
$env:SZU_PASS = $parts[1].TrimEnd("`r")

& $node (Join-Path $dir 'login.js')
$code = $LASTEXITCODE
Remove-Item Env:SZU_USER -ErrorAction SilentlyContinue
Remove-Item Env:SZU_PASS -ErrorAction SilentlyContinue
if ($code -ne 0) { exit $code }

& $node (Join-Path $dir 'digest.js')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $node (Join-Path $dir 'extra.js')
exit $LASTEXITCODE

