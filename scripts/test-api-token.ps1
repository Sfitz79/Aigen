# Test API with comfy tunnel token
$token = "be2499e1edef58815a5f4b9a28d73e29be430d35d00dd2e667d411c792490e3370720f9895c779e336bbf44da452dae0"
$header = @{ "Authorization" = "Bearer $token" }

Write-Host "=== Test: API with comfy tunnel token ==="

$body = @{ mode="storyboard"; steps=20; scene_count=11 } | ConvertTo-Json
Write-Host "Body: $body"

try {
    $result = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json" -Headers $header
    Write-Host "PASS: " $result
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}