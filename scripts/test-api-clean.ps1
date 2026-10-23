# Test storyboard API - clean version
$body = @{ mode='storyboard'; steps=20; scene_count=11 } | ConvertTo-Json
Write-Host "Body: $body"

try {
    $result = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json"
    Write-Host "PASS: " $result
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}