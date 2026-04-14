$port=8080
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")

try {
    $listener.Start()
} catch {
    Write-Host "エラー: ポート $($port) が既に使用されています。" -ForegroundColor Red
    Pause
    exit
}

Write-Host "サーバーが http://localhost:$port で稼働中..." -ForegroundColor Green
Write-Host "終了させる時は、右上の「×」ボタンでこの黒い画面を閉じてください。" -ForegroundColor Cyan

Start-Process "http://localhost:$port"

while ($listener.IsListening) {
    try {
        $context = $listener.GetContext()
        $req = $context.Request
        $res = $context.Response
        $path = $req.Url.LocalPath
        
        if ($path -eq '/') { $path = '/index.html' }
        $target = Join-Path (Get-Location).Path $path
        
        if (Test-Path $target -PathType Leaf) {
            $bytes = [System.IO.File]::ReadAllBytes($target)
            $res.ContentLength64 = $bytes.Length
            
            if ($target.EndsWith('.js') -or $target.EndsWith('.mjs')) { $res.ContentType='application/javascript' }
            elseif ($target.EndsWith('.css')) { $res.ContentType='text/css' }
            elseif ($target.EndsWith('.html')) { $res.ContentType='text/html' }
            elseif ($target.EndsWith('.wasm')) { $res.ContentType='application/wasm' }
            else { $res.ContentType='application/octet-stream' }
            
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $res.StatusCode = 404
            Write-Host "404 見つかりません: $path" -ForegroundColor Yellow
        }
        $res.Close()
    } catch {
        break
    }
}
