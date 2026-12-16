# Creates %USERPROFILE%\.van-gogh\mail.conf for Windows.
#
#   powershell -ExecutionPolicy Bypass -File scripts\setup-mail.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\setup-mail.ps1 -User you@gmail.com -Password "abcd efgh ijkl mnop"
#   $env:VANGOGH_SMTP_USER = "you@gmail.com"; $env:VANGOGH_SMTP_PASSWORD = "abcd..."; .\scripts\setup-mail.ps1
#
# The app password is created at https://myaccount.google.com/apppasswords
# (the Google account needs 2-Step Verification; check the avatar there is the
# account you mean). Re-running replaces the file. It lives outside the repo
# and only the current user can read it, so the password never enters a commit.
[CmdletBinding()]
param(
    [string]$User = $env:VANGOGH_SMTP_USER,
    [string]$Password = $env:VANGOGH_SMTP_PASSWORD,
    [string]$SmtpHost = "smtp.gmail.com",
    [int]$Port = 587,
    [string]$Tls = "starttls"
)

$ErrorActionPreference = "Stop"

Write-Host "Create or revoke app passwords at https://myaccount.google.com/apppasswords"
Write-Host ""

if (-not $User) {
    $User = Read-Host "Gmail address"
}

if (-not $Password) {
    $secure = Read-Host -AsSecureString "App password (input hidden)"
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        $Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

# A pasted app password is shown as "abcd efgh ijkl mnop"; the spaces are
# removed here because the SMTP login needs the compact form.
$User = ($User -replace '\s', '')
$Password = ($Password -replace '\s', '')

if (-not $User -or -not $Password) {
    Write-Error "Need both the address and the app password - nothing written."
    exit 1
}

if ($User -notmatch '@') {
    Write-Error "That does not look like an email address: $User"
    exit 1
}

$dir = Join-Path $env:USERPROFILE ".van-gogh"
$file = Join-Path $dir "mail.conf"
New-Item -ItemType Directory -Force $dir | Out-Null

$lines = @(
    "# VanGogh mail settings - created $(Get-Date -Format 'yyyy-MM-dd').",
    "# SMTP only: this file is the sole source of truth (no environment variables).",
    "# App passwords: https://myaccount.google.com/apppasswords",
    "smtpHost = $SmtpHost",
    "smtpPort = $Port",
    "smtpTls = $Tls",
    "smtpUser = $User",
    "smtpPassword = $Password",
    "from = $User"
)

# UTF8 without BOM: the reader tolerates one, but there is no reason to add it.
[System.IO.File]::WriteAllLines($file, $lines, (New-Object System.Text.UTF8Encoding($false)))

# Only this Windows account may read the password.
try {
    icacls $file /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
} catch {
    Write-Warning "Could not tighten the permissions on $file; check them by hand."
}

Write-Host "Wrote $file"
Write-Host ""

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    Write-Host "Checking the login (no mail is sent)..."
    node (Join-Path $PSScriptRoot "check-smtp.mjs")
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Google refused the login. Create a fresh app password for $User at https://myaccount.google.com/apppasswords and run this again."
        exit 1
    }
    Write-Host ""
    Write-Host "Restart VanGogh, then sign up; the code goes to the address on the form."
} else {
    Write-Host "Node is not installed, so the login was not checked."
    Write-Host "Restart VanGogh and sign up; a refused login shows as 'mail send failed: 535 ...'."
}