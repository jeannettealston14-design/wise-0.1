Add-Type -AssemblyName System.Drawing

$srcPath = 'C:\Users\USER\.gemini\antigravity\brain\e1e82e31-b9e3-47de-9dfb-17d78de95210\.user_uploaded\media_1796035177586_b8928a35.jpg'
$pngOut = 'C:\Users\USER\.gemini\antigravity\scratch\agent-pedagogue\frontend\wise-icon-256.png'
$icoOut = 'C:\Users\USER\.gemini\antigravity\scratch\agent-pedagogue\frontend\wise-icon.ico'

$img = [System.Drawing.Bitmap]::FromFile($srcPath)
$w = $img.Width
$h = $img.Height

$minX = $w; $maxX = 0; $minY = $h; $maxY = 0
for ($y = [int]($h * 0.27); $y -lt [int]($h * 0.72); $y += 2) {
  for ($x = [int]($w * 0.03); $x -lt [int]($w * 0.97); $x += 2) {
    $c = $img.GetPixel($x, $y)
    $isWhite = ($c.R -gt 232 -and $c.G -gt 232 -and $c.B -gt 232)
    $isBlackBg = ($c.R -lt 12 -and $c.G -lt 12 -and $c.B -lt 20)
    if (-not $isWhite -and -not $isBlackBg) {
      if ($x -lt $minX) { $minX = $x }
      if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }
      if ($y -gt $maxY) { $maxY = $y }
    }
  }
}

$bw = [Math]::Max(80, $maxX - $minX)
$bh = [Math]::Max(80, $maxY - $minY)
$side = [Math]::Min($bw, $bh)
$cx = [int](($minX + $maxX - $side) / 2)
$cy = [int](($minY + $maxY - $side) / 2)
# Léger retrait de 4px pour éviter toute bordure blanche anti-aliasée dans les coins arrondis
$inset = [Math]::Max(4, [int]($side * 0.015))
$cropRect = New-Object System.Drawing.Rectangle(($cx + $inset), ($cy + $inset), ($side - $inset * 2), ($side - $inset * 2))

$dst = New-Object System.Drawing.Bitmap(256, 256, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gp = New-Object System.Drawing.Drawing2D.GraphicsPath
$rad = 56
$gp.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90)
$gp.AddArc(256 - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
$gp.AddArc(256 - $rad * 2, 256 - $rad * 2, $rad * 2, $rad * 2, 0, 90)
$gp.AddArc(0, 256 - $rad * 2, $rad * 2, $rad * 2, 90, 90)
$gp.CloseFigure()
$g.SetClip($gp)
$g.DrawImage($img, (New-Object System.Drawing.Rectangle(0, 0, 256, 256)), $cropRect, [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()
$img.Dispose()

$dst.Save($pngOut, [System.Drawing.Imaging.ImageFormat]::Png)
$dst.Dispose()

$pngBytes = [System.IO.File]::ReadAllBytes($pngOut)
$ms = New-Object System.IO.MemoryStream
$bwObj = New-Object System.IO.BinaryWriter($ms)
$bwObj.Write([UInt16]0)
$bwObj.Write([UInt16]1)
$bwObj.Write([UInt16]1)
$bwObj.Write([Byte]0)
$bwObj.Write([Byte]0)
$bwObj.Write([Byte]0)
$bwObj.Write([Byte]0)
$bwObj.Write([UInt16]1)
$bwObj.Write([UInt16]32)
$bwObj.Write([UInt32]$pngBytes.Length)
$bwObj.Write([UInt32]22)
$bwObj.Write($pngBytes)
[System.IO.File]::WriteAllBytes($icoOut, $ms.ToArray())
$bwObj.Dispose()
$ms.Dispose()

Write-Output "OK crop=${cx},${cy},${side} png=$($pngBytes.Length) ico=$((Get-Item $icoOut).Length)"
