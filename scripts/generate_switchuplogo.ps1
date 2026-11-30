Add-Type -AssemblyName System.Drawing

$sourcePath = 'E:\lumina\docs\switchuplogo.png'
$root = Split-Path -Parent $PSScriptRoot
$res = Join-Path $root 'android/app/src/main/res'

if (-not (Test-Path $sourcePath)) { throw "Logo source not found: $sourcePath" }

$source = [System.Drawing.Image]::FromFile($sourcePath)

function Save-ExactResized([string]$path, [int]$width, [int]$height) {
    $bitmap = New-Object System.Drawing.Bitmap($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQualityBicubic
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $scale = [Math]::Min(($width / $script:source.Width), ($height / $script:source.Height))
    $drawWidth = [int]([Math]::Round($script:source.Width * $scale))
    $drawHeight = [int]([Math]::Round($script:source.Height * $scale))
    $left = [int](($width - $drawWidth) / 2)
    $top = [int](($height - $drawHeight) / 2)
    $graphics.DrawImage($script:source, $left, $top, $drawWidth, $drawHeight)
    $graphics.Dispose()

    New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}

# Keep the exact source as the web/PWA source asset.
Copy-Item $sourcePath (Join-Path $root 'public/icons/switchuplogo.png') -Force
Copy-Item $sourcePath (Join-Path $root 'public/icons/logo-source.png') -Force
Copy-Item $sourcePath (Join-Path $root 'public/icons/icon-512.png') -Force
Save-ExactResized (Join-Path $root 'public/icons/icon-192.png') 192 192
Copy-Item $sourcePath (Join-Path $root 'public/icons/maskable-512.png') -Force

foreach ($entry in @(
    @{Dir='mipmap-mdpi'; n=48}, @{Dir='mipmap-hdpi'; n=72}, @{Dir='mipmap-xhdpi'; n=96}, @{Dir='mipmap-xxhdpi'; n=144}, @{Dir='mipmap-xxxhdpi'; n=192}
)) {
    $d = Join-Path $res $entry.Dir
    Save-ExactResized (Join-Path $d 'ic_launcher.png') $entry.n $entry.n
    Save-ExactResized (Join-Path $d 'ic_launcher_round.png') $entry.n $entry.n

    $foregroundSize = [int]([Math]::Round($entry.n * 108 / 48))
    Save-ExactResized (Join-Path $d 'ic_launcher_foreground.png') $foregroundSize $foregroundSize
}

$source.Dispose()
Write-Output 'Updated all app, PWA, and APK launcher assets from switchuplogo.png.'
