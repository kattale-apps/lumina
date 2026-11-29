Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$res = Join-Path $root 'android/app/src/main/res'

function New-LogoBitmap([int]$size, [bool]$square) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $bmp.MakeTransparent()
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $s = [double]$size
    $unit = $s / 512.0

    $navy = [System.Drawing.Color]::FromArgb(0, 45, 99)
    $blue = [System.Drawing.Color]::FromArgb(0, 80, 160)
    $sunYellow = [System.Drawing.Color]::FromArgb(255, 211, 0)
    $sunOrange = [System.Drawing.Color]::FromArgb(255, 173, 0)
    $orange = [System.Drawing.Color]::FromArgb(245, 139, 0)

    $brushNavy = New-Object System.Drawing.SolidBrush($navy)
    $brushBlue = New-Object System.Drawing.SolidBrush($blue)
    $brushYellow = New-Object System.Drawing.SolidBrush($sunYellow)
    $brushOrange = New-Object System.Drawing.SolidBrush($sunOrange)
    $brushHouse = New-Object System.Drawing.SolidBrush($orange)

    # Sun disc
    $g.FillEllipse($brushOrange, [float](76*$unit), [float](78*$unit), [float](360*$unit), [float](360*$unit))
    $g.FillEllipse($brushYellow, [float](82*$unit), [float](84*$unit), [float](348*$unit), [float](348*$unit))

    # Sun rays as rounded-looking tapered rays
    $rays = @(
        @{cx=256; cy=42; rx=18; ry=62},
        @{cx=150; cy=62; rx=18; ry=62; angle=-32},
        @{cx=78; cy=128; rx=18; ry=62; angle=-62},
        @{cx=54; cy=216; rx=18; ry=62; angle=-82},
        @{cx=92; cy=316; rx=18; ry=62; angle=-118},
        @{cx=362; cy=62; rx=18; ry=62; angle=32},
        @{cx=434; cy=128; rx=18; ry=62; angle=62},
        @{cx=458; cy=216; rx=18; ry=62; angle=82},
        @{cx=420; cy=316; rx=18; ry=62; angle=118}
    )
    foreach ($ray in $rays) {
        $cx = [float]($ray.cx*$unit); $cy = [float]($ray.cy*$unit)
        $rx = [float]($ray.rx*$unit); $ry = [float]($ray.ry*$unit)
        $angle = if ($ray.ContainsKey('angle')) { [float]$ray.angle } else { 0 }
        $g.TranslateTransform($cx, $cy)
        $g.RotateTransform($angle)
        $g.FillEllipse($brushYellow, -$rx/2, -$ry/2, $rx, $ry)
        $g.FillEllipse($brushYellow, -$rx/2, -$ry/2, $rx, $ry)
        $g.ResetTransform()
    }

    # Roof: bold navy outline and blue right side
    $roof = New-Object System.Drawing.Drawing2D.GraphicsPath
    $roof.AddPolygon([System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float](38*$unit), [float](268*$unit))),
        (New-Object System.Drawing.PointF([float](246*$unit), [float](112*$unit))),
        (New-Object System.Drawing.PointF([float](444*$unit), [float](268*$unit))),
        (New-Object System.Drawing.PointF([float](444*$unit), [float](312*$unit))),
        (New-Object System.Drawing.PointF([float](402*$unit), [float](312*$unit))),
        (New-Object System.Drawing.PointF([float](402*$unit), [float](438*$unit))),
        (New-Object System.Drawing.PointF([float](70*$unit), [float](438*$unit))),
        (New-Object System.Drawing.PointF([float](70*$unit), [float](312*$unit))),
        (New-Object System.Drawing.PointF([float](38*$unit), [float](312*$unit)))
    ))
    $g.FillPath($brushNavy, $roof)

    # House face
    $house = New-Object System.Drawing.Drawing2D.GraphicsPath
    $house.AddPolygon([System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float](70*$unit), [float](260*$unit))),
        (New-Object System.Drawing.PointF([float](246*$unit), [float](128*$unit))),
        (New-Object System.Drawing.PointF([float](402*$unit), [float](260*$unit))),
        (New-Object System.Drawing.PointF([float](402*$unit), [float](416*$unit))),
        (New-Object System.Drawing.PointF([float](96*$unit), [float](416*$unit))),
        (New-Object System.Drawing.PointF([float](96*$unit), [float](285*$unit)))
    ))
    $g.FillPath($brushBlue, $house)

    # Orange roof/left face, matching the reference
    $leftRoof = New-Object System.Drawing.Drawing2D.GraphicsPath
    $leftRoof.AddPolygon([System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float](82*$unit), [float](250*$unit))),
        (New-Object System.Drawing.PointF([float](246*$unit), [float](128*$unit))),
        (New-Object System.Drawing.PointF([float](374*$unit), [float](250*$unit))),
        (New-Object System.Drawing.PointF([float](332*$unit), [float](250*$unit))),
        (New-Object System.Drawing.PointF([float](332*$unit), [float](356*$unit))),
        (New-Object System.Drawing.PointF([float](96*$unit), [float](356*$unit))),
        (New-Object System.Drawing.PointF([float](96*$unit), [float](250*$unit)))
    ))
    $g.FillPath($brushHouse, $leftRoof)

    # Lightning bolt, yellow with navy lower edge
    $bolt = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bolt.AddPolygon([System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float](252*$unit), [float](186*$unit))),
        (New-Object System.Drawing.PointF([float](138*$unit), [float](318*$unit))),
        (New-Object System.Drawing.PointF([float](220*$unit), [float](318*$unit))),
        (New-Object System.Drawing.PointF([float](148*$unit), [float](462*$unit))),
        (New-Object System.Drawing.PointF([float](330*$unit), [float](286*$unit))),
        (New-Object System.Drawing.PointF([float](244*$unit), [float](286*$unit)))
    ))
    $g.FillPath($brushYellow, $bolt)

    $g.Dispose(); $brushNavy.Dispose(); $brushBlue.Dispose(); $brushYellow.Dispose(); $brushOrange.Dispose(); $brushHouse.Dispose()
    return $bmp
}

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$path) {
    New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

$source = New-LogoBitmap 1024 $false
Save-Png $source (Join-Path $root 'public/icons/logo-source.png')

foreach ($entry in @(
    @{Dir='mipmap-mdpi'; n=48}, @{Dir='mipmap-hdpi'; n=72}, @{Dir='mipmap-xhdpi'; n=96}, @{Dir='mipmap-xxhdpi'; n=144}, @{Dir='mipmap-xxxhdpi'; n=192}
)) {
    $d = Join-Path $res $entry.Dir
    $s = New-Object System.Drawing.Bitmap($entry.n, $entry.n)
    $gg = [System.Drawing.Graphics]::FromImage($s)
    $gg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $gg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $gg.DrawImage($source, 0, 0, $entry.n, $entry.n)
    $gg.Dispose()
    Save-Png $s (Join-Path $d 'ic_launcher.png')
    Save-Png $s (Join-Path $d 'ic_launcher_round.png')
    $s.Dispose()

    # Foreground is used inside the adaptive icon safe zone
    $fn = [int]([double]$entry.n * 108 / 48)
    $fg = New-Object System.Drawing.Bitmap($fn, $fn)
    $fg.MakeTransparent()
    $fgs = [System.Drawing.Graphics]::FromImage($fg)
    $fgs.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $fgs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $margin = [int]($fn * 0.08)
    $fgs.DrawImage($source, $margin, $margin, $fn-(2*$margin), $fn-(2*$margin))
    $fgs.Dispose()
    Save-Png $fg (Join-Path $d 'ic_launcher_foreground.png')
    $fg.Dispose()
}

# PWA and maskable icons
foreach ($n in @(192,512)) {
    $b = New-Object System.Drawing.Bitmap($n, $n)
    $g = [System.Drawing.Graphics]::FromImage($b)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($source, 0, 0, $n, $n)
    $g.Dispose()
    Save-Png $b (Join-Path $root "public/icons/icon-$n.png")
    $b.Dispose()
}

$source.Dispose()
Write-Output 'Generated attached-logo Android and PWA icons.'
