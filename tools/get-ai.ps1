# Fetches the AI parts VideoPro uses and checks each file against the publisher's checksum.
#   Whisper base (speech to text)  - Hugging Face, onnx-community/whisper-base_timestamped, Apache-2.0 / MIT
#   Transformers.js + ONNX Runtime - npm (jsDelivr), Apache-2.0 / MIT
#   MediaPipe selfie segmenter     - npm (jsDelivr) and Google storage, Apache-2.0
# Run:  powershell -ExecutionPolicy Bypass -File tools\get-ai.ps1
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$web = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'web'
$jobs = New-Object System.Collections.ArrayList

function Add-Npm($pkg, $ver, $names, $dest) {
    $list = (Invoke-RestMethod "https://data.jsdelivr.com/v1/packages/npm/$pkg@$ver`?structure=flat").files
    foreach ($n in $names) {
        $f = $list | Where-Object { $_.name -eq $n }
        if (-not $f) { throw "$pkg@$ver has no $n" }
        $hex = -join ([Convert]::FromBase64String($f.hash) | ForEach-Object { $_.ToString('x2') })
        [void]$jobs.Add([pscustomobject]@{ url = "https://cdn.jsdelivr.net/npm/$pkg@$ver$n"; out = (Join-Path $dest (Split-Path $n -Leaf)); sha = $hex })
    }
}

$hf = 'onnx-community/whisper-base_timestamped'
$rev = (Invoke-RestMethod "https://huggingface.co/api/models/$hf").sha
$dst = Join-Path $web 'models\whisper-base'
$top = Invoke-RestMethod "https://huggingface.co/api/models/$hf/tree/$rev"
$onnx = Invoke-RestMethod "https://huggingface.co/api/models/$hf/tree/$rev/onnx"
foreach ($n in 'config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json') {
    $f = $top | Where-Object { $_.path -eq $n }
    [void]$jobs.Add([pscustomobject]@{ url = "https://huggingface.co/$hf/resolve/$rev/$n"; out = (Join-Path $dst $n); sha = $(if ($f.lfs) { $f.lfs.oid } else { '' }) })
}
foreach ($n in 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx') {
    $f = $onnx | Where-Object { $_.path -eq $n }
    [void]$jobs.Add([pscustomobject]@{ url = "https://huggingface.co/$hf/resolve/$rev/$n"; out = (Join-Path $dst $n.Replace('/', '\')); sha = $f.lfs.oid })
}
Add-Npm '@huggingface/transformers' '4.3.2' @('/dist/transformers.web.min.js') (Join-Path (Split-Path $web) 'tools\vendor')
Add-Npm 'onnxruntime-web' '1.31.0-dev.20260914-8d85527a0' @('/dist/ort.wasm.min.mjs', '/dist/ort-wasm-simd-threaded.mjs', '/dist/ort-wasm-simd-threaded.wasm') (Join-Path $web 'lib\ort')
Add-Npm '@mediapipe/tasks-vision' '1.5.0' @('/vision_bundle.mjs', '/wasm/vision_wasm_internal.js', '/wasm/vision_wasm_internal.wasm') (Join-Path $web 'lib\mediapipe')
[void]$jobs.Add([pscustomobject]@{ url = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite'; out = (Join-Path $web 'models\selfie_segmenter.tflite'); sha = '' })

$need = $jobs | Where-Object { -not (Test-Path $_.out) -or ($_.sha -and (Get-FileHash $_.out -Algorithm SHA256).Hash -ne $_.sha) }
if ($need) {
    $cfg = @()
    foreach ($j in $need) {
        New-Item -ItemType Directory -Force (Split-Path $j.out) | Out-Null
        $cfg += "url = `"$($j.url)`""; $cfg += "output = `"$($j.out.Replace('\', '/'))`""
    }
    $tmp = [IO.Path]::GetTempFileName()
    [IO.File]::WriteAllLines($tmp, $cfg)
    & curl.exe --silent --show-error --fail --location --retry 5 --retry-all-errors --parallel --parallel-max 6 --config $tmp
    $code = $LASTEXITCODE
    Remove-Item $tmp
    if ($code -ne 0) { throw "Download failed (curl $code)" }
}
$bad = 0
foreach ($j in $jobs) {
    $h = (Get-FileHash $j.out -Algorithm SHA256).Hash
    $state = if (-not $j.sha) { 'no checksum published' } elseif ($h -eq $j.sha) { 'ok' } else { $bad++; 'CHECKSUM MISMATCH' }
    '{0,-52} {1,8:N2} MB  {2}' -f $j.out.Substring((Split-Path $web).Length + 1), ((Get-Item $j.out).Length / 1MB), $state
}
if ($bad) { throw "$bad file(s) failed the checksum" }
# A worker has no import map, so the copy the app uses names its engine by place instead of by package.
$js = [IO.File]::ReadAllText((Join-Path (Split-Path $web) 'tools\vendor\transformers.web.min.js'))
foreach ($n in '"onnxruntime-web/webgpu"', '"onnxruntime-common"') { if (-not $js.Contains("from$n")) { throw "transformers.js no longer imports $n" }; $js = $js.Replace("from$n", 'from"../ort/ort.wasm.min.mjs"') }
New-Item -ItemType Directory -Force (Join-Path $web 'lib\transformers') | Out-Null
[IO.File]::WriteAllText((Join-Path $web 'lib\transformers\transformers.js'), "/* Transformers.js 4.3.2, (c) Hugging Face, Apache-2.0. Changed for VideoPro: ONNX Runtime is loaded from ../ort. */`n" + $js, (New-Object Text.UTF8Encoding $false))
'Total {0:N1} MB' -f (($jobs | ForEach-Object { (Get-Item $_.out).Length } | Measure-Object -Sum).Sum / 1MB)
