<?php
// Prove whether Byparr's traffic bypasses the VPN, instead of guessing.
//
// Byparr only ever talks to localhost:8191 - the OUTBOUND request is made by the
// Playwright Chromium it launches. So if Norton tunnels everything, the IP the
// browser reports equals the IP the rest of the machine reports. The moment you
// split-tunnel that one binary, the two diverge.
//
// Run:  php byparr-egress-test.php
// Exit: 0 = BYPASSING   1 = TUNNELLED / FAILED

$BYparr = 'http://127.0.0.1:8191/v1';
$CA     = 'C:\\Users\\simon\\cacert.pem';   // needed: PHP curl has no issuer chain
$PROBE  = 'https://api.ipify.org';

/** Public IP as seen by this PHP process - i.e. whatever the VPN tunnel gives. */
function machineIp(string $url, string $ca): string
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,
        CURLOPT_FOLLOWLOCATION => true,
    ]);
    if (is_file($ca)) {
        curl_setopt($ch, CURLOPT_CAINFO, $ca);
    }
    $body = (string) curl_exec($ch);
    $err  = curl_error($ch);
    curl_close($ch);

    if ($err !== '') {
        return 'ERROR: ' . $err;
    }

    return trim($body) ?: 'empty';
}

/** Public IP as seen by the browser Byparr launches. */
function byparrIp(string $url, string $probe): string
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 150,
        CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS     => json_encode([
            'cmd'         => 'request.get',
            'url'         => $probe,
            'max_timeout' => 60000,
        ]),
    ]);
    $raw = (string) curl_exec($ch);
    $err = curl_error($ch);
    curl_close($ch);

    if ($err !== '') {
        return 'ERROR: ' . $err;
    }

    $json = json_decode($raw, true);
    if (!is_array($json)) {
        return 'bad json: ' . substr($raw, 0, 80);
    }

    // Byparr returns {"status":"ok","message":"Success","solution":{...}}
    $solution = $json['solution'] ?? [];
    $body     = (string) ($solution['response'] ?? '');

    if ($body === '') {
        return 'no body; keys=' . implode(',', array_keys($solution));
    }
    if (str_contains($body, 'Just a moment') || stripos($body, 'challenge') !== false) {
        return 'CHALLENGED';
    }

    // Chromium wraps text/plain in a resource:// styled <pre>, so pull the IP out
    // with a regex rather than trusting the body to be bare text.
    if (preg_match('/\d{1,3}(?:\.\d{1,3}){3}/', $body, $m)) {
        return $m[0];
    }

    return trim($body) ?: 'empty body';
}

printf("CA bundle : %s\n", is_file($CA) ? $CA . '  (found)' : $CA . '  (MISSING)');
printf("PHP egress     : %s   <- through the VPN\n", machineIp($PROBE, $CA));
printf("Byparr egress  : %s   <- what we want to be direct\n", byparrIp($BYparr, $PROBE));
echo str_repeat('-', 68), "\n";

$machine = machineIp($PROBE, $CA);
$byparr  = byparrIp($BYparr, $PROBE);

if (str_starts_with($byparr, 'ERROR') || str_starts_with($byparr, 'no ')
    || str_starts_with($byparr, 'bad') || $byparr === 'CHALLENGED' || $byparr === 'empty body') {
    printf("RESULT: FAILED - browser did not return a clean IP (%s).\n", $byparr);
    exit(1);
}

if (str_starts_with($machine, 'ERROR')) {
    printf("RESULT: INCONCLUSIVE - could not read the machine IP (%s).\n", $machine);
    printf("        Fix php curl CA first (see note below), then re-run.\n");
    exit(1);
}

if ($byparr === $machine) {
    printf("RESULT: STILL TUNNELLED - both show %s.\n", $machine);
    echo "        Add the chrome.exe path(s) to Norton's app split-tunnel EXCLUDE list,\n";
    echo "        then re-run. Nothing else needs excluding.\n";
    exit(1);
}

printf("RESULT: BYPASSING - VPN shows %s, Byparr shows %s.\n", $machine, $byparr);
echo "        Split tunnel works. PCPP + direct-retailer scraping can run with the VPN on.\n";
exit(0);
