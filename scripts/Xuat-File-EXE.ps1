$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

Write-Host "=========================================================="
Write-Host "  XUAT FILE CAI DAT WINDOWS (.EXE) - QUAN LY TAP HOA POS  "
Write-Host "=========================================================="

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "May tinh chua cai Node.js LTS (v20+). Vui long tai tai https://nodejs.org/"
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw "Khong tim thay npm tren may tinh."
}

Write-Host "`n[1/5] Cai dat thu vien he thong..."
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "npm install that bai." }

Write-Host "`n[2/5] Cai dat cong cu dong goi Electron Windows (.exe)..."
npm install --no-save --no-audit --no-fund electron electron-builder
if ($LASTEXITCODE -ne 0) { throw "Cai dat electron-builder that bai." }

Write-Host "`n[3/5] Bien dich giao dien web & may chu nhung..."
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build that bai." }
npm run build:server
if ($LASTEXITCODE -ne 0) { throw "npm run build:server that bai." }

Write-Host "`n[4/5] Dong goi QuanLyTapHoa-Setup.exe & Portable.exe..."
npx electron-builder --config electron-builder.yml --win
if ($LASTEXITCODE -ne 0) { throw "electron-builder that bai." }

Write-Host "`n[5/5] Ky so Authenticode SHA-256 cho file .exe..."
$SignScript = Join-Path $RootDir "scripts\sign-windows.ps1"
if ($env:CSC_LINK) {
  & $SignScript -ReleaseDir (Join-Path $RootDir "release")
} else {
  & $SignScript -ReleaseDir (Join-Path $RootDir "release") -GenerateTestCert
}

$ReleasePath = Join-Path $RootDir "release"
Write-Host "`nHOAN TAT! Cac file .exe da duoc xuat tai: $ReleasePath"
Get-ChildItem -Path $ReleasePath -Filter "*.exe" | Select-Object Name, Length
if (Test-Path $ReleasePath) {
  Start-Process explorer.exe $ReleasePath
}
