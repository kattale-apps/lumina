Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$sourcePath = 'E:\lumina\docs\switchuplogo.png'
if (-not (Test-Path $sourcePath)) { $sourcePath = Join-Path $root 'public/icons/switchuplogo.png' }
$res = Join-Path $root 'android/app/src/main/res'

if (-not (Test-Path $sourcePath)) { throw "Logo source not found: $sourcePath" }

$source = [System.Drawing.Image]::FromFile($sourcePath)

function Save-ExactResized([string]$path, [int]$width, [int]$height, [double]$fill = 1.0) {
    $bitmap = New-Object System.Drawing.Bitmap($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $scale = [Math]::Min(($width / $script:source.Width), ($height / $script:source.Height)) * $fill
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
    Save-ExactResized (Join-Path $d 'ic_launcher.png') $entry.n $entry.n 0.9
    Save-ExactResized (Join-Path $d 'ic_launcher_round.png') $entry.n $entry.n 0.8

    # Adaptive icon (Android 8+): a 108dp layer that launchers mask to a circle or squircle of
    # about 72dp, so the logo must sit inside the central 66dp safe zone or its edges get cut off.
    $foregroundSize = [int]([Math]::Round($entry.n * 108 / 48))
    Save-ExactResized (Join-Path $d 'ic_launcher_foreground.png') $foregroundSize $foregroundSize (64 / 108)
}

# Android 12+ splash icon (drawable/splash_icon via values-v31/styles.xml): a 288dp canvas that
# the system crops to the central 192dp circle, so the logo takes half the canvas height.
foreach ($entry in @(
    @{Dir='drawable-mdpi'; s=1}, @{Dir='drawable-hdpi'; s=1.5}, @{Dir='drawable-xhdpi'; s=2}, @{Dir='drawable-xxhdpi'; s=3}, @{Dir='drawable-xxxhdpi'; s=4}
)) {
    $n = [int](288 * $entry.s)
    Save-ExactResized (Join-Path (Join-Path $res $entry.Dir) 'splash_icon.png') $n $n 0.5
}

# Full-screen splash images (Android 11 and older, and the window behind the web page while it
# loads): the logo centred on white, keeping each image's existing size.
Get-ChildItem -Path $res -Recurse -Filter 'splash.png' | ForEach-Object {
    $existing = [System.Drawing.Image]::FromFile($_.FullName)
    $w = $existing.Width; $h = $existing.Height
    $existing.Dispose()
    $bitmap = New-Object System.Drawing.Bitmap($w, $h)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::White)
    $box = [Math]::Min($w, $h) * 0.35
    $scale = [Math]::Min(($box / $source.Width), ($box / $source.Height))
    $dw = [int]($source.Width * $scale); $dh = [int]($source.Height * $scale)
    $graphics.DrawImage($source, [int](($w - $dw) / 2), [int](($h - $dh) / 2), $dw, $dh)
    $graphics.Dispose()
    $bitmap.Save($_.FullName, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}

$source.Dispose()
Write-Output 'Updated all app, PWA, APK launcher and splash assets from switchuplogo.png.'
