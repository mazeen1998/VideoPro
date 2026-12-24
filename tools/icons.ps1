# Draws windows\app.ico, from the same shape as web\icon.svg. (Android draws its icon from android\res\drawable\front.xml.)
#   powershell -ExecutionPolicy Bypass -File tools\icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Add-Logo($g, [single]$x, [single]$y, [single]$size) {
    $k = $size / 32; $g.TranslateTransform($x, $y); $g.ScaleTransform($k, $k)
    $a = New-Object Drawing.Drawing2D.GraphicsPath; $a.AddLine(4.5, 5, 18.8, 5); $a.AddLine(18.8, 5, 12.2, 27); $a.AddLine(12.2, 27, 4.5, 27); $a.AddArc(3, 24, 3, 3, 90, 90); $a.AddArc(3, 5, 3, 3, 180, 90); $a.CloseFigure()
    $b = New-Object Drawing.Drawing2D.GraphicsPath; $b.AddLine(21.8, 5, 27.5, 5); $b.AddArc(26, 5, 3, 3, 270, 90); $b.AddArc(26, 24, 3, 3, 0, 90); $b.AddLine(27.5, 27, 15.2, 27); $b.CloseFigure()
    $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 255, 180, 84))), $a); $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 108, 178, 255))), $b); $g.ResetTransform()
}
# share: how much of the picture the logo takes. Its own empty border makes room for a little more than all of it
function New-Picture([int]$size, [double]$share) {
    $big = New-Object Drawing.Bitmap ($size * 4), ($size * 4), ([Drawing.Imaging.PixelFormat]::Format32bppPArgb); $g = [Drawing.Graphics]::FromImage($big); $g.SmoothingMode = 'AntiAlias'; $g.Clear([Drawing.Color]::Transparent); $n = $size * 4; $s = $n * $share; Add-Logo $g (($n - $s) / 2) (($n - $s) / 2) $s; $g.Dispose()
    $out = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb); $g = [Drawing.Graphics]::FromImage($out); $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingMode = 'SourceCopy'
    $w = New-Object Drawing.Imaging.ImageAttributes; $w.SetWrapMode('TileFlipXY'); $g.DrawImage($big, (New-Object Drawing.Rectangle 0, 0, $size, $size), 0, 0, $n, $n, 'Pixel', $w); $g.Dispose(); $big.Dispose(); return $out
}
function Get-Png($bmp) { $m = New-Object IO.MemoryStream; $bmp.Save($m, [Drawing.Imaging.ImageFormat]::Png); return , $m.ToArray() }
# small icons as plain bitmaps, which every part of Windows can read
function Get-Dib($bmp) {
    $n = $bmp.Width; $m = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $m; $w.Write([int]40); $w.Write([int]$n); $w.Write([int]($n * 2)); $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]0); $w.Write([int]0); foreach ($i in 1..4) { $w.Write([int]0) }
    for ($y = $n - 1; $y -ge 0; $y--) { for ($x = 0; $x -lt $n; $x++) { $w.Write([int]$bmp.GetPixel($x, $y).ToArgb()) } }
    $row = [int]([Math]::Ceiling($n / 32)) * 4; for ($y = $n - 1; $y -ge 0; $y--) { $line = New-Object byte[] $row; for ($x = 0; $x -lt $n; $x++) { if ($bmp.GetPixel($x, $y).A -eq 0) { $line[$x -shr 3] = $line[$x -shr 3] -bor (128 -shr ($x -band 7)) } }; $w.Write($line) }
    return , $m.ToArray()
}

$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256; $data = foreach ($s in $sizes) { $b = New-Picture $s 1.12; if ($s -ge 128) { , (Get-Png $b) } else { , (Get-Dib $b) }; $b.Dispose() }
$m = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $m; $w.Write([int16]0); $w.Write([int16]1); $w.Write([int16]$sizes.Count); $at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) { $q = [byte]($sizes[$i] -band 255); $w.Write($q); $w.Write($q); $w.Write([byte]0); $w.Write([byte]0); $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]$data[$i].Length); $w.Write([int]$at); $at += $data[$i].Length }
foreach ($d in $data) { $w.Write([byte[]]$d) }; [IO.File]::WriteAllBytes((Join-Path $root 'windows\app.ico'), $m.ToArray())
"windows\app.ico $([int]((Get-Item (Join-Path $root 'windows\app.ico')).Length / 1KB)) KB"
