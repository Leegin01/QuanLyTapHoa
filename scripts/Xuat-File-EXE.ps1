$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

Write-Host "=========================================================="
Write-Host "  XUAT FILE CAI DAT WINDOWS (.EXE) - QUAN LY TAP HOA POS  "
Write-Host "=========================================================="

$ReleasePath = Join-Path $RootDir "release"
$TempPfx = Join-Path $env:TEMP ("QuanLyTapHoa-Sign-" + [Guid]::NewGuid().ToString("N") + ".pfx")
$CerOut = Join-Path $ReleasePath "QuanLyTapHoa-RootCert.cer"
$CreatedLocalPfx = $false

try {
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

  $SignScript = Join-Path $RootDir "scripts\sign-windows.ps1"
  if (-not $env:CSC_LINK) {
    Write-Host "`n[4/5] Tao chung thu ky so SHA-256 ca nhan de ky toan bo file .exe..."
    if (-not (Test-Path $ReleasePath)) {
      New-Item -ItemType Directory -Path $ReleasePath -Force | Out-Null
    }
    $rawPass = & $SignScript -ReleaseDir $ReleasePath -CreateCertOnly -OutPfxPath $TempPfx -OutCerPath $CerOut
    $pfxPass = ($rawPass | Select-Object -Last 1).ToString().Trim()
    $env:CSC_LINK = $TempPfx
    $env:CSC_KEY_PASSWORD = $pfxPass
    $env:CSC_IDENTITY_AUTO_DISCOVERY = "true"
    $CreatedLocalPfx = $true
  }

  Write-Host "`n[5/5] Dong goi & ky so QuanLyTapHoa-Setup.exe + Portable.exe..."
  npx electron-builder --config electron-builder.yml --win
  if ($LASTEXITCODE -ne 0) { throw "electron-builder that bai." }

  if ($CreatedLocalPfx -and (Test-Path $TempPfx)) {
    & $SignScript -ReleaseDir $ReleasePath -PfxPath $TempPfx -PfxPassword $env:CSC_KEY_PASSWORD
  } else {
    & $SignScript -ReleaseDir $ReleasePath
  }

  $ChecksumFile = Join-Path $ReleasePath "SHA256SUMS.txt"
  if (Test-Path $ChecksumFile) { Remove-Item $ChecksumFile -Force }
  Get-ChildItem -Path $ReleasePath -Filter "*.exe" | ForEach-Object {
    $hash = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
    "$hash  $($_.Name)" | Out-File -FilePath $ChecksumFile -Append -Encoding utf8
  }

  Write-Host "`nHOAN TAT! Da xuat toan bo file .exe tai: $ReleasePath"
  Get-ChildItem -Path $ReleasePath -Filter "*.exe" | Select-Object Name, Length
  if (Test-Path $ReleasePath) {
    Start-Process explorer.exe $ReleasePath
  }
} catch {
  Write-Host "`n[LOI] $($_.Exception.Message)" -ForegroundColor Red
  Read-Host "Nhan Enter de dong"
  exit 1
} finally {
  if ($CreatedLocalPfx -and (Test-Path $TempPfx)) {
    Remove-Item -Path $TempPfx -Force -ErrorAction SilentlyContinue
  }
}
