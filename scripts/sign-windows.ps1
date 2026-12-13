param(
  [Parameter(Mandatory = $true)]
  [string]$ReleaseDir,

  [string]$PfxPath = "",
  [string]$PfxPassword = "",
  [switch]$GenerateTestCert,
  [switch]$CreateCertOnly,
  [string]$OutPfxPath = "",
  [string]$OutCerPath = "",
  [string]$PublisherCN = "CN=Quan Ly Tap Hoa POS",
  [string]$TimestampUrl = "http://timestamp.digicert.com"
)

$ErrorActionPreference = "Stop"

if ($CreateCertOnly) {
  $certDir = Split-Path -Parent $OutPfxPath
  if ($certDir -and -not (Test-Path $certDir)) {
    New-Item -ItemType Directory -Path $certDir -Force | Out-Null
  }
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $PublisherCN `
    -KeyAlgorithm RSA `
    -KeyLength 2048 `
    -HashAlgorithm SHA256 `
    -NotAfter (Get-Date).AddYears(3) `
    -CertStoreLocation "Cert:\CurrentUser\My"

  $tempPass = if ($PfxPassword) { $PfxPassword } else { [Guid]::NewGuid().ToString("N") }
  $securePass = ConvertTo-SecureString -String $tempPass -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $OutPfxPath -Password $securePass | Out-Null
  if ($OutCerPath) {
    Export-Certificate -Cert $cert -FilePath $OutCerPath | Out-Null
  }
  Remove-Item -Path "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force -ErrorAction SilentlyContinue
  Write-Output $tempPass
  exit 0
}

function Find-SignTool {
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  $sdkRoots = @(
    "${env:ProgramFiles(x86)}\Windows Kits\10\bin",
    "${env:ProgramFiles}\Windows Kits\10\bin"
  )
  foreach ($root in $sdkRoots) {
    if (Test-Path $root) {
      $found = Get-ChildItem -Path $root -Recurse -Filter "signtool.exe" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match "\\x64\\signtool\.exe$" } |
        Sort-Object FullName -Descending |
        Select-Object -First 1
      if ($found) { return $found.FullName }
    }
  }
  return $null
}

if (-not (Test-Path $ReleaseDir)) {
  throw "Khong tim thay thu muc release: $ReleaseDir"
}

$exeFiles = @(Get-ChildItem -Path $ReleaseDir -Filter "*.exe" -File)
$unpackedExe = Join-Path $ReleaseDir "win-unpacked\QuanLyTapHoa.exe"
if (Test-Path $unpackedExe) {
  $exeFiles += Get-Item -Path $unpackedExe
}
if ($exeFiles.Count -eq 0) {
  throw "Khong co file .exe nao trong $ReleaseDir de ky so."
}

$tempCertPath = $null
$signCert = $null

if ($PfxPath -and (Test-Path $PfxPath)) {
  Write-Host "Su dung chung thu so .pfx da cung cap: $PfxPath"
} elseif ($GenerateTestCert) {
  Write-Host "Dang tao chung thu so Authenticode noi bo cho cua hang ($PublisherCN)..."
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $PublisherCN `
    -KeyAlgorithm RSA `
    -KeyLength 2048 `
    -HashAlgorithm SHA256 `
    -NotAfter (Get-Date).AddYears(3) `
    -CertStoreLocation "Cert:\CurrentUser\My"

  $tempPass = [Guid]::NewGuid().ToString("N")
  $securePass = ConvertTo-SecureString -String $tempPass -Force -AsPlainText
  $tempCertPath = Join-Path $ReleaseDir "QuanLyTapHoa-CodeSign-Temp.pfx"
  $publicCerPath = Join-Path $ReleaseDir "QuanLyTapHoa-RootCert.cer"

  Export-PfxCertificate -Cert $cert -FilePath $tempCertPath -Password $securePass | Out-Null
  Export-Certificate -Cert $cert -FilePath $publicCerPath | Out-Null
  Remove-Item -Path "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force -ErrorAction SilentlyContinue

  $PfxPath = $tempCertPath
  $PfxPassword = $tempPass
  $signCert = $cert
  Write-Host "Da xuat chung thu cong khai noi bo: $publicCerPath"
} else {
  Write-Host "Dang kiem tra chu ky so tren cac file .exe..."
}

$signTool = Find-SignTool

if ($PfxPath -and (Test-Path $PfxPath)) {
  foreach ($file in $exeFiles) {
    Write-Host "Dang ky so SHA-256 cho: $($file.Name)"
    if ($signTool) {
      $tsArgs = @("sign", "/fd", "SHA256", "/f", $PfxPath)
      if ($PfxPassword) {
        $tsArgs += @("/p", $PfxPassword)
      }
      $tsArgs += @("/tr", $TimestampUrl, "/td", "SHA256", $file.FullName)
      & $signTool @tsArgs 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) {
        Write-Host "  (May chu timestamp khong phan hoi, dang ky so noi bo khong timestamp...)"
        $noTsArgs = @("sign", "/fd", "SHA256", "/f", $PfxPath)
        if ($PfxPassword) {
          $noTsArgs += @("/p", $PfxPassword)
        }
        $noTsArgs += $file.FullName
        & $signTool @noTsArgs
        if ($LASTEXITCODE -ne 0) {
          throw "signtool that bai tren $($file.Name) voi ma loi $LASTEXITCODE"
        }
      }
    } else {
      if (-not $signCert) {
        $col = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2Collection
        $col.Import($PfxPath, $PfxPassword, [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::Exportable)
        $signCert = $col | Where-Object { $_.HasPrivateKey } | Select-Object -First 1
      }
      if (-not $signCert) {
        throw "Khong tim thay private key trong file .pfx"
      }
      $res = $null
      try {
        $res = Set-AuthenticodeSignature -FilePath $file.FullName -Certificate $signCert -HashAlgorithm SHA256 -TimestampServer $TimestampUrl -ErrorAction Stop
      } catch {
        $res = $null
      }
      if (-not $res -or $res.Status -eq "UnknownError") {
        $res = Set-AuthenticodeSignature -FilePath $file.FullName -Certificate $signCert -HashAlgorithm SHA256
      }
      if ($res.Status -eq "UnknownError") {
        throw "Set-AuthenticodeSignature that bai tren $($file.Name): $($res.StatusMessage)"
      }
    }
  }
}

if ($tempCertPath -and (Test-Path $tempCertPath)) {
  Remove-Item -Path $tempCertPath -Force
}

Write-Host "`n=== KIEM TRA CHU KY SO TREN CAC FILE .EXE ==="
foreach ($file in $exeFiles) {
  $sig = Get-AuthenticodeSignature -FilePath $file.FullName
  $subject = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { "Chua ky" }
  $thumb = if ($sig.SignerCertificate) { $sig.SignerCertificate.Thumbprint } else { "-" }
  Write-Host ("{0} | Status={1} | Signer={2} | Thumbprint={3}" -f $file.Name, $sig.Status, $subject, $thumb)
}
