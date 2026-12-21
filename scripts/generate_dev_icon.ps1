# The dev app's icon (android/app/src/dev/res): the Solar Switch logo with a white outline on a dark
# background and a yellow "DEV" tag, so the test app is easy to tell apart from the real one.
# Made from the real app's icon (android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png).
# Run: powershell -ExecutionPolicy Bypass -File scripts/generate_dev_icon.ps1
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$main = Join-Path $root 'android/app/src/main/res'
$dev = Join-Path $root 'android/app/src/dev/res'
$dark = [System.Drawing.Color]::FromArgb(255, 14, 23, 20)

function New-Graphics($bmp) {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    return $g
}

# The adaptive-icon foreground at 432 px (108 dp at xxxhdpi), transparent around the logo.
$src = [System.Drawing.Image]::FromFile((Join-Path $main 'mipmap-xxxhdpi/ic_launcher_foreground.png'))
$fg = New-Object System.Drawing.Bitmap(432, 432)
$g = New-Graphics $fg
$scale = 0.78
$w = [int](432 * $scale)
$x = [int]((432 - $w) / 2)
$y = [int](190 - $w / 2)

# White outline: the logo's shape in white, drawn around it in every direction.
$white = New-Object System.Drawing.Imaging.ColorMatrix
$white.Matrix00 = 0; $white.Matrix11 = 0; $white.Matrix22 = 0
$white.Matrix40 = 1; $white.Matrix41 = 1; $white.Matrix42 = 1
$attrs = New-Object System.Drawing.Imaging.ImageAttributes
$attrs.SetColorMatrix($white)
$r = 7
for ($a = 0; $a -lt 360; $a += 15) {
    $dx = [int][Math]::Round($r * [Math]::Cos($a * [Math]::PI / 180))
    $dy = [int][Math]::Round($r * [Math]::Sin($a * [Math]::PI / 180))
    $g.DrawImage($src, (New-Object System.Drawing.Rectangle(($x + $dx), ($y + $dy), $w, $w)), 0, 0, 432, 432, [System.Drawing.GraphicsUnit]::Pixel, $attrs)
}
$g.DrawImage($src, (New-Object System.Drawing.Rectangle($x, $y, $w, $w)))

# The "DEV" tag under the logo, inside the safe zone every launcher shape keeps.
$tagW = 124; $tagH = 42; $tagX = (432 - $tagW) / 2; $tagY = 286
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$rad = $tagH
$path.AddArc($tagX, $tagY, $rad, $rad, 90, 180)
$path.AddArc($tagX + $tagW - $rad, $tagY, $rad, $rad, 270, 180)
$path.CloseFigure()
$g.FillPath((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 211, 0))), $path)
$font = New-Object System.Drawing.Font('Arial', 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
$g.DrawString('DEV', $font, (New-Object System.Drawing.SolidBrush($dark)), (New-Object System.Drawing.RectangleF($tagX, ($tagY + 1), $tagW, $tagH)), $fmt)
$g.Dispose()

$densities = @{ 'mdpi' = 1.0; 'hdpi' = 1.5; 'xhdpi' = 2.0; 'xxhdpi' = 3.0; 'xxxhdpi' = 4.0 }
foreach ($d in $densities.Keys) {
    $k = $densities[$d]
    $dir = Join-Path $dev "mipmap-$d"
    New-Item -ItemType Directory -Force $dir | Out-Null

    # Adaptive foreground (108 dp); the background colour is in values/ic_launcher_background.xml.
    $s = [int](108 * $k)
    $out = New-Object System.Drawing.Bitmap($s, $s)
    $og = New-Graphics $out
    $og.DrawImage($fg, 0, 0, $s, $s)
    $og.Dispose()
    $out.Save((Join-Path $dir 'ic_launcher_foreground.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $out.Dispose()

    # Older phones (before Android 8): a dark square with rounded corners, and a dark circle.
    $l = [int](48 * $k)
    foreach ($round in @($false, $true)) {
        $icon = New-Object System.Drawing.Bitmap($l, $l)
        $ig = New-Graphics $icon
        $shape = New-Object System.Drawing.Drawing2D.GraphicsPath
        if ($round) { $shape.AddEllipse(0, 0, ($l - 1), ($l - 1)) }
        else {
            $c = [int]($l * 0.36)
            $shape.AddArc(0, 0, $c, $c, 180, 90); $shape.AddArc(($l - 1 - $c), 0, $c, $c, 270, 90)
            $shape.AddArc(($l - 1 - $c), ($l - 1 - $c), $c, $c, 0, 90); $shape.AddArc(0, ($l - 1 - $c), $c, $c, 90, 90)
            $shape.CloseFigure()
        }
        $ig.FillPath((New-Object System.Drawing.SolidBrush($dark)), $shape)
        $ig.SetClip($shape)
        $big = [int]($l * 1.5)
        $off = [int](($l - $big) / 2)
        $ig.DrawImage($fg, $off, $off, $big, $big)
        $ig.Dispose()
        $name = if ($round) { 'ic_launcher_round.png' } else { 'ic_launcher.png' }
        $icon.Save((Join-Path $dir $name), [System.Drawing.Imaging.ImageFormat]::Png)
        $icon.Dispose()
    }
}
$fg.Dispose()
$src.Dispose()
Write-Output "Dev icons written to $dev"
