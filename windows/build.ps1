# Builds VideoPro for Windows with the C# compiler that comes with Windows. Nothing to install.
#   powershell -ExecutionPolicy Bypass -File windows\build.ps1
# Result: dist\VideoPro-Setup.exe. It is the whole app in one file: it installs itself, or runs without installing.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "C# compiler not found at $csc" }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$build = Join-Path $here 'build'; $dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $build, $dist | Out-Null
if (-not (Test-Path (Join-Path $here 'app.ico'))) { & (Join-Path $root 'tools\icons.ps1') }

# the web folder travels inside the exe. It is packed again only when something in it is newer than the last pack.
$web = Join-Path $root 'web'; $zip = Join-Path $build 'web.zip'
$files = Get-ChildItem $web -Recurse -File
$newest = ($files | Measure-Object LastWriteTimeUtc -Maximum).Maximum
$have = 0; if (Test-Path $zip) { $z = [IO.Compression.ZipFile]::OpenRead($zip); $have = $z.Entries.Count; $z.Dispose() }
if (-not (Test-Path $zip) -or $newest -gt (Get-Item $zip).LastWriteTimeUtc -or $have -ne $files.Count) {
    if (Test-Path $zip) { Remove-Item $zip -Force }
    $z = [IO.Compression.ZipFile]::Open($zip, 'Create')
    foreach ($f in $files) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $f.FullName, $f.FullName.Substring($web.Length + 1).Replace('\', '/'), $(if ($f.Length -gt 5MB) { 'Fastest' } else { 'Optimal' })) }
    $z.Dispose()
}

$out = Join-Path $dist 'VideoPro-Setup.exe'
$sources = Get-ChildItem (Join-Path $here 'src') -Filter *.cs | ForEach-Object { $_.FullName }
$refs = 'System.dll', 'System.Core.dll', 'Microsoft.CSharp.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll' | ForEach-Object { "/r:$_" }
& $csc /nologo /target:winexe /optimize+ /platform:anycpu /codepage:65001 /warn:4 /nowarn:0649,0169,0414 "/win32manifest:$(Join-Path $here 'src\app.manifest')" "/win32icon:$(Join-Path $here 'app.ico')" "/resource:$zip,web.zip" "/out:$out" @refs @sources
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed.' }
"Built $out ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB)"
