$body = @{ mode='storyboard'; steps=20; scene_count=11 } | ConvertTo-Json
Write-Host "Body: $body"
try {
    $result = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Body $body -ContentType "application/json"
    Write-Host "Result: $result"
} catch {
    $err = $_.Exception
    Write-Host "Error: $err"
    Write-Host "Error type: $($err.GetType().Name)"
    # Try to get inner error
    if ($err.InnerException) {
        Write-Host "Inner: $($err.InnerException.Message)"
    }
}