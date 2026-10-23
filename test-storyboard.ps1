# Posts the shared storyboard fixture to the local studio.
#
# The storyboard text lives in ONE place - scripts/fixtures/apex-4k-3-storyboard.json -
# so this harness and the acceptance render can never drift apart. The previous
# version carried its own copy-pasted storyboard AND posted it as a bare JSON
# string, so `body.mode` was undefined and it never actually ran storyboard mode.
$fixturePath = Join-Path $PSScriptRoot 'scripts\fixtures\apex-4k-3-storyboard.json'
$fixture = Get-Content -Raw -LiteralPath $fixturePath | ConvertFrom-Json

# The container is the real runtime: take ITS password, falling back to the host env.
$password = $env:AUTH_PASSWORD
try {
    $c = (docker exec aigen_app printenv AUTH_PASSWORD).Trim()
    if ($c) { $password = $c }
} catch { }

$login = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/auth/login' `
    -Body (@{ password = $password } | ConvertTo-Json) -ContentType 'application/json' -SessionVariable session

$body = @{
    mode        = 'storyboard'
    storyboard  = $fixture.storyboard
    steps       = 20
    size        = '1344x768'
    sceneImages = @($fixture.sceneImages)
    music       = $false
} | ConvertTo-Json -Depth 5

try {
    $r = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/advert/run' `
        -Body $body -ContentType 'application/json' -WebSession $session
    Write-Output "SUCCESS: $r"
} catch {
    Write-Output "ERROR: $_"
}
