param(
  [switch]$PublishToGitHub,
  [string]$Repo = "",
  [string]$Tag = "",
  [string]$Notes = "",
  [switch]$NoPause
)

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
$LocalPfxPassword = ""

$PrevCscLink = $env:CSC_LINK
$PrevCscPass = $env:CSC_KEY_PASSWORD
$PrevWinCscLink = $env:WIN_CSC_LINK
$PrevWinCscPass = $env:WIN_CSC_KEY_PASSWORD
$PrevAutoDiscovery = $env:CSC_IDENTITY_AUTO_DISCOVERY

try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "May tinh chua cai Node.js LTS (v20+). Vui long tai tai https://nodejs.org/"
  }
  $nodeMajor = [int]((node -v).TrimStart('v').Split('.')[0])
  if ($nodeMajor -lt 20) {
    throw "Phien ban Node.js hien tai qua cu (v$nodeMajor). Vui long cai Node.js v20 tro len tai https://nodejs.org/"
  }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "Khong tim thay npm tren may tinh."
  }

  $BuildDir = Join-Path $RootDir "build"
  $IconPath = Join-Path $BuildDir "icon.ico"
  if (-not (Test-Path $IconPath)) {
    $SourcePng = @(
      (Join-Path $BuildDir "icon.png"),
      (Join-Path $RootDir "public\pwa-512x512.png"),
      (Join-Path $RootDir "public\pwa-192x192.png")
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1

    if (-not $SourcePng) {
      throw "Thieu file bieu tuong build\icon.ico va anh nguon PNG."
    }

    Write-Host "Dang tu dong tao bieu tuong Windows build\icon.ico tu $SourcePng..."
    if (-not (Test-Path $BuildDir)) {
      New-Item -ItemType Directory -Path $BuildDir -Force | Out-Null
    }
    Add-Type -AssemblyName System.Drawing
    $srcImg = [System.Drawing.Image]::FromFile($SourcePng)
    try {
      $sizes = @(256, 128, 64, 48, 32, 16)
      $frames = New-Object System.Collections.Generic.List[byte[]]
      foreach ($sz in $sizes) {
        $bmp = New-Object System.Drawing.Bitmap($sz, $sz)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.DrawImage($srcImg, 0, 0, $sz, $sz)
        $g.Dispose()
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $frames.Add($ms.ToArray())
        $ms.Dispose()
      }
      $fs = [System.IO.File]::Open($IconPath, [System.IO.FileMode]::Create)
      $bw = New-Object System.IO.BinaryWriter($fs)
      $bw.Write([uint16]0)
      $bw.Write([uint16]1)
      $bw.Write([uint16]$sizes.Count)
      $offset = 6 + (16 * $sizes.Count)
      for ($i = 0; $i -lt $sizes.Count; $i++) {
        $sz = $sizes[$i]
        $bytes = $frames[$i]
        $bw.Write([byte]$(if ($sz -eq 256) { 0 } else { $sz }))
        $bw.Write([byte]$(if ($sz -eq 256) { 0 } else { $sz }))
        $bw.Write([byte]0)
        $bw.Write([byte]0)
        $bw.Write([uint16]1)
        $bw.Write([uint16]32)
        $bw.Write([uint32]$bytes.Length)
        $bw.Write([uint32]$offset)
        $offset += $bytes.Length
      }
      foreach ($bytes in $frames) {
        $bw.Write($bytes)
      }
      $bw.Flush()
      $bw.Dispose()
      $fs.Dispose()
    } finally {
      $srcImg.Dispose()
    }
  }

  Write-Host "`n[1/5] Cai dat thu vien he thong..."
  npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm install that bai." }

  Write-Host "`n[2/5] Cai dat cong cu dong goi Electron Windows (.exe)..."
  npm install --no-save --no-audit --no-fund electron "electron-builder@^26.18.0"
  if ($LASTEXITCODE -ne 0) { throw "Cai dat electron-builder that bai." }

  Write-Host "`n[3/5] Bien dich giao dien web & may chu nhung..."
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build that bai." }
  npm run build:server
  if ($LASTEXITCODE -ne 0) { throw "npm run build:server that bai." }

  if (-not (Test-Path (Join-Path $RootDir "dist\index.html"))) {
    throw "Bien dich giao dien thieu dist\index.html."
  }
  if (-not (Test-Path (Join-Path $RootDir "dist-electron\server.mjs"))) {
    throw "Bien dich may chu nhung thieu dist-electron\server.mjs."
  }

  if (-not (Test-Path $ReleasePath)) {
    New-Item -ItemType Directory -Path $ReleasePath -Force | Out-Null
  } else {
    Get-ChildItem -Path $ReleasePath -Filter "*.exe" -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
  }

  $SignScript = Join-Path $RootDir "scripts\sign-windows.ps1"
  if (-not $PrevCscLink -and -not $PrevWinCscLink) {
    Write-Host "`n[4/5] Tao chung thu ky so SHA-256 ca nhan..."
    try {
      $rawPass = & $SignScript -ReleaseDir $ReleasePath -CreateCertOnly -OutPfxPath $TempPfx -OutCerPath $CerOut
      if ($LASTEXITCODE -eq 0 -and (Test-Path $TempPfx)) {
        $LocalPfxPassword = ($rawPass | Select-Object -Last 1).ToString().Trim()
        $CreatedLocalPfx = $true
      }
    } catch {
      Write-Host "[CANH BAO] Khong tao duoc chung thu tu ky tren may nay: $($_.Exception.Message)" -ForegroundColor Yellow
      Write-Host "           Se tiep tuc dong goi file .exe khong ky so." -ForegroundColor Yellow
    }
  } else {
    Write-Host "`n[4/5] Su dung chung thu ky so da cau hinh san..."
  }

  Write-Host "`n[5/5] Dong goi QuanLyTapHoa-Setup.exe + Portable.exe..."
  # Tam tat auto-sign trong electron-builder de tranh loi winCodeSign symlink (privilege) tren Windows thuong
  # va ky so truc tiep bang scripts\sign-windows.ps1 ngay sau khi dong goi.
  $env:CSC_LINK = $null
  $env:CSC_KEY_PASSWORD = $null
  $env:WIN_CSC_LINK = $null
  $env:WIN_CSC_KEY_PASSWORD = $null
  $env:CSC_IDENTITY_AUTO_DISCOVERY = "false"

  $ebBin = Join-Path $RootDir "node_modules\.bin\electron-builder.cmd"
  if (Test-Path $ebBin) {
    & $ebBin --config electron-builder.yml --win
  } else {
    npx --no-install electron-builder --config electron-builder.yml --win
  }
  if ($LASTEXITCODE -ne 0) { throw "electron-builder that bai (ma loi $LASTEXITCODE)." }

  Write-Host "`nDang ky so & tao ma kiem tra SHA-256..."
  try {
    $signPfx = $null
    $signPass = ""
    if ($CreatedLocalPfx -and (Test-Path $TempPfx)) {
      $signPfx = $TempPfx
      $signPass = $LocalPfxPassword
    } elseif ($PrevWinCscLink -and (Test-Path $PrevWinCscLink)) {
      $signPfx = $PrevWinCscLink
      $signPass = $PrevWinCscPass
    } elseif ($PrevCscLink -and (Test-Path $PrevCscLink)) {
      $signPfx = $PrevCscLink
      $signPass = $PrevCscPass
    }

    if ($signPfx) {
      & $SignScript -ReleaseDir $ReleasePath -PfxPath $signPfx -PfxPassword $signPass
    } else {
      & $SignScript -ReleaseDir $ReleasePath
    }
  } catch {
    Write-Host "[CANH BAO] Ky so .exe gap loi: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host "           File .exe da duoc dong goi xong va van chay binh thuong." -ForegroundColor Yellow
  }

  Write-Host "`nDang cap nhat latest.yml (SHA-512) & SHA256SUMS.txt sau khi ky so..."
  node (Join-Path $RootDir "scripts\publish-github-release.mjs") --checksums-only --dir $ReleasePath
  if ($LASTEXITCODE -ne 0) {
    $ChecksumFile = Join-Path $ReleasePath "SHA256SUMS.txt"
    if (Test-Path $ChecksumFile) { Remove-Item $ChecksumFile -Force }
    Get-ChildItem -Path $ReleasePath -Filter "*.exe" -File | Sort-Object Name | ForEach-Object {
      $hash = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
      "$hash  $($_.Name)" | Out-File -FilePath $ChecksumFile -Append -Encoding utf8
    }
  }

  Write-Host "`nHOAN TAT! Da xuat toan bo file .exe tai: $ReleasePath" -ForegroundColor Green
  Get-ChildItem -Path $ReleasePath -Filter "*.exe" -File | Select-Object Name, Length

  if ($PublishToGitHub) {
    Write-Host "`nDang day file .exe, latest.yml & SHA256SUMS.txt len GitHub Release..." -ForegroundColor Cyan
    $pubArgs = @((Join-Path $RootDir "scripts\publish-github-release.mjs"), "--dir", $ReleasePath)
    if ($Repo) { $pubArgs += @("--repo", $Repo) }
    if ($Tag) { $pubArgs += @("--tag", $Tag) }
    if ($Notes) { $pubArgs += @("--notes", $Notes) }
    node @pubArgs
    if ($LASTEXITCODE -ne 0) {
      throw "Day file .exe len GitHub Release that bai (ma loi $LASTEXITCODE)."
    }
  }

  if (-not $NoPause -and (Test-Path $ReleasePath)) {
    Start-Process explorer.exe $ReleasePath
  }
} catch {
  Write-Host "`n[LOI] $($_.Exception.Message)" -ForegroundColor Red
  if (-not $NoPause) {
    Read-Host "Nhan Enter de dong"
  }
  exit 1
} finally {
  $env:CSC_LINK = $PrevCscLink
  $env:CSC_KEY_PASSWORD = $PrevCscPass
  $env:WIN_CSC_LINK = $PrevWinCscLink
  $env:WIN_CSC_KEY_PASSWORD = $PrevWinCscPass
  $env:CSC_IDENTITY_AUTO_DISCOVERY = $PrevAutoDiscovery
  if ($CreatedLocalPfx -and (Test-Path $TempPfx)) {
    Remove-Item -Path $TempPfx -Force -ErrorAction SilentlyContinue
  }
}
