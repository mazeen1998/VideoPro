# Runs the checks inside the real Windows app, in several copies at once, off the screen.
#   powershell -ExecutionPolicy Bypass -File tests\windows.ps1 [-Out folder] [-Jobs 'host,files','edit:edit+touch', ...] [-Seconds 100]
param([string]$Out = (Join-Path $env:TEMP 'videopro-tests'), [string[]]$Jobs = @('host,files', 'edit:edit+touch+save+loss', 'edit:seek+jobs+photos', 'edit:export', 'more:colours+beats+listen+drops', 'more:split+turned+sizes+full', 'ai:follow+cut', 'ai:captions', 'more:german', 'more:exact+blend', 'added:steady+shaky', 'added:calmer+light', 'added:pauses+split', 'added:area+sound', 'say:voice+captions+panel', 'say:script', 'keep:backup+opus', 'fixes:saving+files+sound+ducks+letters', 'fixes:chip+hands+panels+voice'), [int]$Seconds = 100)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path; $exe = Join-Path (Split-Path -Parent $here) 'dist\VideoPro-Setup.exe'; $script = [IO.File]::ReadAllText((Join-Path $here 'windows.js'))
if ($Jobs.Count -eq 1 -and $Jobs[0].Contains(' ')) { $Jobs = $Jobs[0].Split(' ') }
$run = @(foreach ($j in $Jobs) {
    $dir = Join-Path $Out ($j -replace '[^a-z]+', '-'); New-Item -ItemType Directory -Force $dir | Out-Null; foreach ($f in 'report.txt', 'log.txt') { $q = Join-Path $dir $f; if (Test-Path $q) { Remove-Item $q } }
    [IO.File]::WriteAllText((Join-Path $dir 'start.js'), "window.PARTS = '$j';`n$script")
    $p = Start-Process $exe -PassThru -ArgumentList "--test `"$dir\start.js`" --tests `"$here`" --out `"$dir`" --pick `"$dir\made.mp4`" --seconds $Seconds"; $null = $p.Handle; [pscustomobject]@{ Job = $j; P = $p; Dir = $dir }
})
$bad = 0
foreach ($r in $run) {
    [void]$r.P.WaitForExit(($Seconds + 15) * 1000); if (-not $r.P.HasExited) { "=== $($r.Job): did not end (process $($r.P.Id))"; $bad++; continue }
    if ($r.P.ExitCode -ne 0) { $bad++ }; "=== $($r.Job): exit code $($r.P.ExitCode)"; Get-Content (Join-Path $r.Dir 'report.txt') -Encoding UTF8; $l = Join-Path $r.Dir 'log.txt'; if (Test-Path $l) { '--- log'; Get-Content $l -Encoding UTF8 -TotalCount 12 }
}
if ($bad) { "$bad of $($run.Count) FAILED"; exit 1 } else { "all $($run.Count) passed" }
