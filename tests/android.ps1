# Runs the editor on a stand-in phone: the Android app's own file server on this PC, see tests\android\Desk.java.
#   powershell -ExecutionPolicy Bypass -File tests\android.ps1 [-Port 8771]
# Then open http://localhost:8771/tests/android.html in Edge or Chrome, in the browser's phone view.
param([int]$Port = 8771)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path); $out = Join-Path $env:TEMP 'videopro-desk'; $classes = Join-Path $out 'classes'
$jdk = @($env:JAVA_HOME) + @(Get-ChildItem "$env:LOCALAPPDATA\Programs", "$env:ProgramFiles\Java" -Directory -Filter 'jdk*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }) | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\javac.exe')) } | Select-Object -First 1
if (-not $jdk) { throw 'No JDK found. Set JAVA_HOME.' }
New-Item -ItemType Directory -Force $classes | Out-Null
& "$jdk\bin\javac.exe" -encoding UTF-8 --add-modules jdk.httpserver -d $classes (Join-Path $root 'android\src\app\videopro\editor\Content.java') (Join-Path $root 'tests\android\Desk.java'); if ($LASTEXITCODE) { throw 'Compilation failed' }
& "$jdk\bin\java.exe" --add-modules jdk.httpserver "-Dfile.encoding=UTF-8" "-Dsun.jnu.encoding=UTF-8" -cp $classes app.videopro.editor.Desk $root (Join-Path $out 'shelf') $Port
