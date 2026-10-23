# Test API with different auth approaches
$body = @{ mode='storyboard'; steps=20; scene_count=11 } | ConvertTo-Json

# Approach 1: Ollama tunnel token
$header1 = @{ "Authorization" = "Bearer d5e241263f6f21841378f127f27168f6c5633aeadc7f2eaa7b721094c2914a21cbac67ee04959ce5af9c01df433d4755" }
Write-Host "=== Test 1: Ollama tunnel token ==="
try {
    $r = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json" -Headers $header1
    Write-Host "PASS: " $r
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}

# Approach 2: No auth
Write-Host "`n=== Test 2: No auth ==="
try {
    $r = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json"
    Write-Host "PASS: " $r
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}

# Approach 3: Custom header with comfy token
Write-Host "`n=== Test 3: Custom header X-Auth-Token ==="
$header3 = @{ "X-Auth-Token" = "be2499e1edef58815a5f4b9a28d73e29be430d35d00dd2e667d411c792490e3370720f9895c779e336bbf44da452dae0" }
try {
    $r = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json" -Headers $header3
    Write-Host "PASS: " $r
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}

# Approach 4: Token as query parameter
Write-Host "`n=== Test 4: Token as query param ==="
try {
    $uri = "https://aigen.pctechguy.app/api/advert/run?token=be2499e1edef58815a5f4b9a28d73e29be430d35d00dd2e667d411c792490e3370720f9895c779e336bbf44da452dae0"
    $r = Invoke-RestMethod -Method Post -Uri $uri -Body $body -ContentType "application/json"
    Write-Host "PASS: " $r
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}