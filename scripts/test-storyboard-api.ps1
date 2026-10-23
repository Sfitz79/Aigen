# Test storyboard API with TTS bridge token
$token = "82GXbI5V4abckdMt2aYooabcs0qcrWNhQ05v"
$header = @{ "Authorization" = "Bearer $token" }

Write-Host "=== Test 1: Health Check === "
try {
    $health = Invoke-RestMethod -Method Get -Uri "https://aigen.pctechguy.app/api/health" -Headers $header
    Write-Host "PASS: Health endpoint OK"
    Write-Host "Response: " ($health | ConvertTo-Json -Compress)
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}

Write-Host "`n=== Test 2: Storyboard API (11-scene, 55s, steps=20) === "
# Use a here-string with escaped quotes for the body
$body = @"
{
  "mode": "storyboard",
  "steps": 20,
  "scene_count": 11,
  "title": "FrostByte XT launch",
  "brand_line": "pctechguyonline.com",
  "voiceover_script": "Meet the FrostByte XT. Built for 1440p, and ready for anything. Hand-built, tested, and backed by a two-year warranty. Yours from twelve ninety-nine. From intense gaming sessions to creative projects, this PC handles it all with ease. With free delivery and a two-year warranty, your dream rig is just a few clicks away. Experience the perfect blend of power, style, and reliability -- only at pctechguyonline.com.",
  "music_style": "Confident cinematic tech, warm synths, steady build, no vocals"
}
"@

Write-Host "Body length: " ($body.Length)
try {
    $result = Invoke-RestMethod -Method Post -Uri "https://aigen.pctechguy.app/api/advert/run" -Headers $header -Body $body -ContentType "application/json"
    Write-Host "PASS: Storyboard API returned"
    Write-Host "Result: " ($result | ConvertTo-Json -Compress)
} catch {
    Write-Host "FAIL: " $_.Exception.Message
}