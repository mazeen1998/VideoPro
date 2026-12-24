# Builds VideoPro for Android with the Android SDK's own tools. No Gradle and no downloads.
#   powershell -ExecutionPolicy Bypass -File android\build.ps1
# Needs a JDK 17 and an Android SDK with build-tools and platforms\android-34.
# Result: dist\VideoPro.apk, signed with this PC's Android debug key. A phone accepts an update only when it is signed with the
# same key, so keep %USERPROFILE%\.android\debug.keystore. To sign with your own key:
#   ... android\build.ps1 -Key my.keystore -Alias myname        (asks for the password)
param([string]$Key = (Join-Path $env:USERPROFILE '.android\debug.keystore'), [string]$Alias = 'androiddebugkey')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path; $root = Split-Path -Parent $here; $build = Join-Path $here 'build'; $dist = Join-Path $root 'dist'

$sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $sdk) { throw 'No Android SDK found. Set ANDROID_HOME.' }
$tools = Get-ChildItem (Join-Path $sdk 'build-tools') -Directory | Sort-Object { [version]($_.Name -replace '[^0-9.].*$', '') } | Select-Object -Last 1 -ExpandProperty FullName
$platform = Join-Path $sdk 'platforms\android-34\android.jar'; if (-not (Test-Path $platform)) { throw "Missing $platform" }
$jdk = @($env:JAVA_HOME) + @(Get-ChildItem "$env:LOCALAPPDATA\Programs", "$env:ProgramFiles\Java", "$env:ProgramFiles\Eclipse Adoptium" -Directory -Filter 'jdk*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }) | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\javac.exe')) } | Select-Object -First 1
if (-not $jdk) { throw 'No JDK found. Set JAVA_HOME.' }
$env:JAVA_HOME = $jdk; $env:Path = (Join-Path $jdk 'bin') + ';' + $env:Path
function Invoke-Tool([string]$what, [scriptblock]$run) { $o = & $run; if ($LASTEXITCODE -ne 0) { $o | Out-Host; throw "$what failed" }; $o }

# the web folder travels inside the app
New-Item -ItemType Directory -Force $dist, $build | Out-Null
foreach ($d in 'gen', 'classes', 'dex') { $p = Join-Path $build $d; if (Test-Path $p) { Remove-Item $p -Recurse -Force }; New-Item -ItemType Directory $p | Out-Null }
robocopy (Join-Path $root 'web') (Join-Path $build 'assets\web') /MIR /NJH /NJS /NDL /NFL /NP | Out-Null; if ($LASTEXITCODE -ge 8) { throw 'Copying the web folder failed' }

Push-Location $build
try {
    Invoke-Tool 'aapt2 compile' { & "$tools\aapt2.exe" compile --dir (Join-Path $here 'res') -o res.zip }
    Invoke-Tool 'aapt2 link' { & "$tools\aapt2.exe" link -o base.apk -I $platform --manifest (Join-Path $here 'AndroidManifest.xml') --java gen --min-sdk-version 29 --target-sdk-version 34 res.zip }
    $src = Get-ChildItem (Join-Path $here 'src'), gen -Recurse -Filter *.java | ForEach-Object { $_.FullName }
    Invoke-Tool 'javac' { & "$jdk\bin\javac.exe" -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$platform;$tools\core-lambda-stubs.jar" -d classes $src }
    $cls = Get-ChildItem classes -Recurse -Filter *.class | ForEach-Object { $_.FullName }
    Invoke-Tool 'd8' { & "$tools\d8.bat" --release --lib $platform --min-api 29 --output dex $cls }
    Push-Location dex; try { Invoke-Tool 'aapt add' { & "$tools\aapt.exe" add ..\base.apk classes.dex } | Out-Null } finally { Pop-Location }
    # added by name: aapt2 -A writes backslashes on Windows, and Android would not find the files
    $web = Get-ChildItem assets\web -Recurse -File | ForEach-Object { 'assets/web/' + $_.FullName.Substring((Join-Path $build 'assets\web').Length + 1).Replace('\', '/') }
    Invoke-Tool 'aapt add' { & "$tools\aapt.exe" add base.apk $web } | Out-Null
    Invoke-Tool 'zipalign' { & "$tools\zipalign.exe" -p -f 4 base.apk aligned.apk }
    $apk = Join-Path $dist 'VideoPro.apk'; $pass = if ($Alias -eq 'androiddebugkey') { '--ks-pass', 'pass:android', '--key-pass', 'pass:android' } else { @() }
    Invoke-Tool 'apksigner' { & "$tools\apksigner.bat" sign --ks $Key --ks-key-alias $Alias @pass --v1-signing-enabled false --out $apk aligned.apk }
    Invoke-Tool 'apksigner verify' { & "$tools\apksigner.bat" verify --min-sdk-version 29 $apk }
    $list = @(& "$tools\aapt.exe" list $apk); $lost = @($web | Where-Object { $list -cnotcontains $_ }); if ($lost -or $list -match '\\' -or $list -cnotcontains 'classes.dex') { throw "The app is incomplete: $($lost | Select-Object -First 3)" }
    if (Test-Path "$apk.idsig") { Remove-Item "$apk.idsig" }; Remove-Item base.apk, aligned.apk, res.zip
} finally { Pop-Location }
"Built $apk ($([math]::Round((Get-Item $apk).Length / 1MB, 1)) MB)"
