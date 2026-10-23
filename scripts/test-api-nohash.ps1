# Test storyboard API with session auth
$body = @{ mode='storyboard'; steps=20; scene_count=11 } | ConvertTo-Json
Write-Host "Body: $body"

try {
    # No auth header - see if session-based auth works
    $result = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json"
    Write-Host "PASS: " $result
} catch {
    $err = $_.Exception
    Write-Host "HTTP " $err.StatusCode.Value -- " " $err.Message
}