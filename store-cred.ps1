# 在本机保存深大统一身份认证凭据（DPAPI 加密，仅当前 Windows 用户可解密）
# 用法：右键“使用 PowerShell 运行”，或在终端里执行 powershell -ExecutionPolicy Bypass -File store-cred.ps1
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$credPath = Join-Path $dir 'cred.dat'

Write-Host ''
Write-Host '== 深圳大学统一身份认证（公文通登录用） ==' -ForegroundColor Cyan
Write-Host '凭据只会保存在本机，使用 Windows DPAPI 加密（同一台电脑的同一 Windows 账户才能解密）。' -ForegroundColor DarkGray
Write-Host ''

$user = Read-Host '学号/工号'
if ([string]::IsNullOrWhiteSpace($user)) { Write-Host '未输入账号，已取消。' -ForegroundColor Red; exit 1 }
$pwdSecure = Read-Host '密码（输入时不显示）' -AsSecureString

$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pwdSecure)
try {
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
if ([string]::IsNullOrEmpty($plain)) { Write-Host '未输入密码，已取消。' -ForegroundColor Red; exit 1 }

$combined = $user.Trim() + "`n" + $plain
$sec = ConvertTo-SecureString -String $combined -AsPlainText -Force
ConvertFrom-SecureString -SecureString $sec | Set-Content -Path $credPath -Encoding Ascii

Write-Host ''
Write-Host "已保存：$credPath" -ForegroundColor Green
Write-Host '如需删除：Remove-Item "' -NoNewline; Write-Host $credPath -NoNewline; Write-Host '"'
