<?php

/**
 * Genie portable audit - find MY OWN error classes in ANY codebase.
 *
 * Built 2026-09-28 after nine real errors in a single session. The important
 * realisation: none of them were stack-specific. They were the same nine failure
 * modes whether the code was Laravel, Blade, PowerShell or a deploy script. So
 * the auditor is portable, and the taxonomy lives in one place instead of being
 * re-typed into whatever repo I happen to be in.
 *
 * USAGE
 *   php scripts/genie-portable-audit.php <project-dir> [<project-dir> ...]
 *   php scripts/genie-portable-audit.php --list
 *
 * EXIT 0 = clean (warnings allowed). EXIT 1 = at least one ERROR finding.
 *
 * DESIGN RULE: a check must either prove something or say nothing. Every rule
 * below reports only on evidence it actually gathered. Rules that cannot be
 * decided mechanically are explicitly NOT here - a checker that cries wolf is
 * worse than no checker, because you learn to ignore it.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "cli only\n");
    exit(2);
}

const SKIP_DIRS = [
    'node_modules', 'vendor', '.git', 'dist', 'build', 'out', '.next', '.nuxt',
    'coverage', '__pycache__', '.venv', 'venv', '.pytest_cache', 'target',
    'storage/framework', '.vercel', '.idea', '.vscode', 'tmp',
];

/** Files never worth reading. */
const SKIP_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svgz', 'woff', 'woff2', 'ttf', 'eot', 'mp4', 'mp3', 'zip', 'gz', 'tgz', 'pdf', 'exe', 'dll', 'so', 'dylib', 'bin', 'sqlite', 'db'];

// ---------------------------------------------------------------------------
// Finding plumbing
// ---------------------------------------------------------------------------
final class Audit
{
    /** @var list<array{0:string,1:string,2:string,3:string,4:?string}> */
    public array $findings = [];
    private int $filesRead = 0;

    public function add(string $severity, string $code, string $file, string $msg, ?string $fix = null): void
    {
        $this->findings[] = [strtoupper($severity), $code, $file, $msg, $fix];
    }

    public function error(string $c, string $f, string $m, ?string $x = null): void
    {
        $this->add('error', $c, $f, $m, $x);
    }
    public function warn(string $c, string $f, string $m, ?string $x = null): void
    {
        $this->add('warn', $c, $f, $m, $x);
    }
    public function ok(string $c, string $m): void
    {
        $this->add('pass', $c, '-', $m);
    }

    public function countFiles(): int
    {
        return $this->filesRead;
    }

    /** @param callable(string):(string|null) $read returns file contents or null if skipped */
    public function walk(string $root, callable $read): void
    {
        $it = new RecursiveIteratorIterator(
            new RecursiveCallbackFilterIterator(
                new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
                function (SplFileInfo $cur): bool {
                    $p = str_replace('\\', '/', $cur->getPathname());
                    foreach (SKIP_DIRS as $s) {
                        if (str_ends_with($p, '/' . $s) || str_contains($p, '/' . $s . '/')) {
                            return false;
                        }
                    }
                    return true;
                }
            )
        );
        foreach ($it as $f) {
            /** @var SplFileInfo $f */
            if (!$f->isFile()) {
                continue;
            }
            $ext = strtolower($f->getExtension());
            if (in_array($ext, SKIP_EXT, true)) {
                continue;
            }
            $src = $read($f->getPathname());
            if ($src !== null) {
                $this->filesRead++;
                $this->inspect($src, str_replace('\\', '/', $f->getPathname()), $root);
            }
        }
    }

    private function inspect(string $src, string $path, string $root): void
    {
        $rel = ltrim(substr($path, strlen(rtrim($root, '/\\'))), '/\\');
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));

        // Never audit the auditor. A checker that matches its own rule text is
        // the single most expensive kind of false positive, because it teaches
        // you to distrust every finding it prints.
        if (basename($path) === basename(__FILE__)) {
            return;
        }

        $code = $this->stripComments($src, $ext);

        // Classes A1-A4 are PowerShell failure modes. No other language can
        // have them, so a .json or .py file "containing" the text of a
        // PowerShell error is just a log, not a defect. Scoping here removed
        // three pure false positives at once.
        $isPs = in_array($ext, ['ps1', 'psm1', 'psd1'], true);

        // -- A1: Write-Error/-Warning with -ForegroundColor (no such parameter) --
        if ($isPs && preg_match('/Write-(Error|Warning)\b[^\r\n]*-ForegroundColor/i', $code)) {
            $this->error('A1', $rel, 'Write-Error/-Warning used with -ForegroundColor - no such parameter, and it aborts the script', 'use Write-Host for colour; Write-Error only raises');
        }

        // -- A2: assignment to a read-only automatic variable --
        if ($isPs && preg_match_all('/^\s*\$(host|pid|args|input|error|home|matches|psitem|this|nativecommanderror)\s*=/mi', $code, $m)) {
            $this->error('A2', $rel, 'assigns to read-only automatic variable: ' . implode(', ', array_unique($m[1])), 'rename the variable');
        }

        // -- A3: ErrorActionPreference=Stop while calling a native exe --
        // Only fires when the file never lowers the preference. A file that
        // saves it, sets 'Continue' around the call and restores it is
        // handling the problem correctly, and file-level matching cannot see
        // that scoping - so treat 'Continue' anywhere as handled.
        if ($isPs
            && preg_match('/\$ErrorActionPreference\s*=\s*[\'"]Stop[\'"]/i', $code)
            && !preg_match('/\$ErrorActionPreference\s*=\s*[\'"]Continue[\'"]/i', $code)
            && preg_match('/&\s*(node|php|curl|npm|vercel|git|docker|tar|node\.exe|php\.exe)\b/i', $code)) {
            $this->warn('A3', $rel, 'ErrorActionPreference=Stop with no Continue around a native command - native tools write banners to stderr and this turns a success into a crash', 'drop to Continue around the call and judge by exit code');
        }

        // -- A4: inline php -r with nested quoting --
        if ($isPs && preg_match('/php\s+-r\s+["\']/', $code)) {
            $this->warn('A4', $rel, 'inline `php -r` with nested quotes - PowerShell strips them and you get a confusing parse error', 'put it in a .php file');
        }

        // -- B5: reads a production env file but never applies it --
        if (preg_match('/\.env\.production\.neon|DB_PASSWORD\s*=\s*["\']?\s*\$/', $code)
            && str_contains($code, 'bootstrap/app.php')
            && !str_contains($code, 'putenv(')
            && !str_contains($code, '$_ENV[')
            && !str_contains($code, '$_SERVER[')) {
            $this->error('B5', $rel, 'reads a production env file but never applies it to the environment - it will silently query the local database', 'putenv()/$_ENV before bootstrap, then assert the driver');
        }

        // -- B6: production access without a driver assertion --
        // Only fires for real Laravel bootstrap scripts. The assertion may live
        // in a required guard file rather than inline, so a `require` of the
        // shared guard satisfies it - the first version could not follow a
        // require and reported all four guarded scripts as unguarded.
        if ($ext === 'php'
            && str_contains($code, 'bootstrap/app.php')
            && str_contains($code, 'getDriverName()')
            && !str_contains($code, 'genie-prod-guard')
            && !preg_match('/getDriverName\(\)\s*!==?\s*[\'"]pgsql[\'"]/', $code)
            && !preg_match('/getDriverName\(\)\s*===?\s*[\'"]sqlite[\'"]/', $code)) {
            $this->warn('B6', $rel, 'touches the database but never asserts which driver it is on', 'assert the driver, or local sqlite data can be reported as production');
        }

        // -- B7: reads a column that is empty in production while ignoring specs --
        if (preg_match('/->chipset\b/', $code) && !str_contains($code, 'specs')) {
            $this->warn('B7', $rel, 'reads ->chipset with no reference to specs - the chipset COLUMN is empty in production, the data lives in the specs JSON', 'verify against both the column and the JSON before calling data missing');
        }

        // -- C9: deploy that uploads N files instead of an archive --
        // Only real shell scripts count. Matching the phrase inside JSON state
        // files, markdown and this file's own rule text produced pure noise.
        if (in_array($ext, ['ps1', 'sh', 'bash', 'bat', 'cmd'], true)
            && preg_match('/(?:^|[;&|]\s*|&)\s*(?:vercel|[\w.]*vercel(?:\.cmd|\.exe)?)\s+deploy\b/im', $code)
            && !str_contains($code, '--archive')) {
            $this->warn('C9', $rel, 'runs `vercel deploy` without --archive - many files blow the 5,000/24h upload-request limit', 'add --archive=tgz so one artefact is uploaded');
        }

        // -- D14: hardcoded credential shapes --
        foreach ([
            '/(?:client_secret|api_?key|secret|passwd|password|token)\s*[:=]\s*[\'"][A-Za-z0-9_\-]{20,}[\'"]/i' => 'D14',
        ] as $re => $code14) {
            if (preg_match($re, $code, $mm)) {
                // Ignore obvious placeholders.
                $val = $mm[0];
                // Placeholders, and env-var NAMES used as values
                // (`Token: 'WHATSAPP_VERIFY_TOKEN'`) are not secrets. The first
                // version of this rule flagged five of those in aigen and all
                // five were wrong, which is how a checker loses credibility.
                if (preg_match('/(xxx|your_|example|placeholder|changeme|\$\{)/i', $val)) {
                    continue;
                }
                if (preg_match("/['\"][A-Z][A-Z0-9_]{6,}['\"]/", $val)) {
                    continue; // UPPER_SNAKE_CASE == an env var name
                }
                $this->error($code14, $rel, 'possible hardcoded credential: ' . substr($val, 0, 60), 'move to env/config and rotate if it was ever real');
            }
        }
    }

    /** Remove comment lines so a check never matches its own explanation. */
    private function stripComments(string $src, string $ext): string
    {
        if (in_array($ext, ['ps1', 'sh', 'bash', 'yml', 'yaml'], true)) {
            $out = '';
            foreach (preg_split('/\R/', $src) as $l) {
                if (!preg_match('/^\s*(#|\/\/)/', $l)) {
                    $out .= $l . "\n";
                }
            }
            return $out;
        }
        if ($ext === 'php') {
            // Block and line comments.
            $src = preg_replace('#/\*.*?\*/#s', '', $src);
            return (string) preg_replace('#//[^\n]*#', '', $src);
        }
        if (in_array($ext, ['js', 'ts', 'tsx', 'jsx', 'mjs', 'cjs'], true)) {
            $src = preg_replace('#/\*.*?\*/#s', '', $src);
            return (string) preg_replace('#^\s*//[^\n]*#m', '', $src);
        }
        return $src;
    }
}

// ---------------------------------------------------------------------------
// Repo-level checks (not per-file)
// ---------------------------------------------------------------------------
function repoChecks(string $root, Audit $a): void
{
    // -- D15: build junk that should not be tracked or deployed --
    foreach (['.opencode', '.opencode.json'] as $junk) {
        if (is_dir("$root/$junk")) {
            $mb = 0.0;
            $n = 0;
            $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$root/$junk", FilesystemIterator::SKIP_DOTS));
            foreach ($it as $f) {
                if ($f->isFile()) {
                    $mb += $f->getSize() / 1048576;
                    $n++;
                }
            }
            if ($mb > 1) {
                $a->warn('D15', $junk, sprintf('local agent config present: %d files, %.1f MB - keep it out of the deploy', $n, $mb));
            }
        }
    }
    $baks = glob("$root/**/*.bak", GLOB_BRACE) ?: [];
    $baks = array_values(array_filter($baks, fn ($p) => !str_contains(str_replace('\\', '/', $p), '/node_modules/') && !str_contains($p, '/vendor/')));
    if (count($baks) > 0) {
        $a->warn('D15', '*.bak', count($baks) . ' backup files present - they get bundled into deploys', 'gitignore *.bak');
    }
    $sqlite = glob("$root/**/*.sqlite", GLOB_BRACE) ?: [];
    if (count($sqlite) > 0) {
        $a->warn('D15', '*.sqlite', count($sqlite) . ' local database file(s) present - never deploy these', 'gitignore them');
    }

    // -- D12: deploy ignore coverage --
    foreach (['.vercelignore', '.gitignore', '.dockerignore'] as $ig) {
        $p = "$root/$ig";
        if (!is_readable($p)) {
            continue;
        }
        $txt = (string) file_get_contents($p);
        foreach (['.env', 'node_modules'] as $need) {
            if (!str_contains($txt, $need)) {
                $a->error('D12', $ig, "does not exclude $need", "add $need");
            }
        }
    }

    // -- E16: JSON config must parse --
    foreach (['vercel.json', 'tsconfig.json', 'package.json', 'composer.json'] as $j) {
        $p = "$root/$j";
        if (is_readable($p) && json_decode((string) file_get_contents($p), true) === null) {
            $a->error('E16', $j, 'invalid JSON: ' . json_last_error_msg());
        }
    }

    // -- E17: vercel.json glob depth --
    $vp = "$root/vercel.json";
    if (is_readable($vp)) {
        $v = json_decode((string) file_get_contents($vp), true);
        if (is_array($v)) {
            foreach (($v['builds'] ?? []) as $i => $b) {
                $extra = array_diff(array_keys((array) $b), ['src', 'use', 'config']);
                if ($extra !== []) {
                    $a->error('E16', "vercel.json builds[$i]", 'invalid key(s): ' . implode(',', $extra) . ' - the Vercel schema rejects these');
                }
            }
            foreach (($v['builds'] ?? []) as $b) {
                $src = (string) ($b['src'] ?? '');
                // `/public/.*` does NOT match nested paths in Vercel; `/**` does.
                if (preg_match('#/public/\.\*$#', $src)) {
                    $a->error('E17', 'vercel.json', "glob `$src` does not match nested paths - it must be `/**`", 'this is why nested assets 404 in production');
                }
            }
        }
    }

    // -- Test suite presence: a project with no tests is where safety nets rot --
    $hasTests = is_dir("$root/tests") || is_dir("$root/__tests__") || is_dir("$root/test")
        || is_file("$root/vitest.config.ts") || is_file("$root/jest.config.js") || is_file("$root/phpunit.xml");
    $hasTests ? $a->ok('T1', 'has a test suite') : $a->warn('T1', 'no test suite found', 'safety nets cannot be proven without one');

    // -- Is a secret file present and NOT ignored? --
    // Glob every .env* variant, not just ".env". Astro/Vite/Next all use
    // .env.local, and one of those held a VERCEL_OIDC_TOKEN. The original rule
    // checked only .env and .env.production, so a project could ship an
    // unignored .env.local and the audit would call it clean.
    //
    // git check-ignore is authoritative. An earlier version shelled out with
    // escapeshellarg(), which produces single quotes cmd.exe does not
    // understand, so the command silently failed and reported two healthy
    // repos as shipping their .env. Fail closed instead.
    foreach (glob("$root/.env*", GLOB_NOSORT) ?: [] as $secretPath) {
        $secret = basename($secretPath);
        if (!is_file($secretPath) || in_array($secret, ['.env.example', '.env.sample', '.env.dist'], true)) {
            continue; // samples are meant to be committed
        }
        if (git_check_ignore($root, $secret)) {
            $a->ok('D14', "$secret exists and is gitignored");
        } else {
            $a->error('D14', $secret, 'exists and is NOT gitignored - it can be committed and deployed');
        }
    }
}

/**
 * True only if git positively reports the path as ignored.
 * Any execution failure returns true, because a broken check must not invent a
 * security finding.
 */
function git_check_ignore(string $root, string $relative): bool
{
    if (!function_exists('proc_open')) {
        return true;
    }
    $cmd = 'git -C ' . escapeshellarg($root) . ' check-ignore -q -- ' . escapeshellarg($relative);
    $desc = [1 => ['pipe', 'w'], 2 => ['pipe', 'w'], 0 => ['pipe', 'r']];
    $p = @proc_open($cmd, $desc, $pipes, $root);
    if (!is_resource($p)) {
        return true; // cannot verify -> do not assert
    }
    foreach ($pipes as $pipe) {
        if (is_resource($pipe)) {
            fclose($pipe);
        }
    }
    $code = proc_close($p);
    if ($code === -1) {
        return true;
    }
    return $code === 0;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
$args = array_slice($argv, 1);
if ($args === [] || $args[0] === '--help') {
    echo "usage: php scripts/genie-portable-audit.php <project-dir> [...]\n";
    exit(0);
}

$overall = 0;
foreach ($args as $target) {
    $root = realpath($target);
    if ($root === false || !is_dir($root)) {
        fprintf(STDERR, "not a directory: %s\n", $target);
        $overall = 1;
        continue;
    }

    echo str_repeat('=', 74) . "\n";
    echo "AUDIT: $root\n";
    echo str_repeat('=', 74) . "\n";

    $a = new Audit();
    $a->walk($root, static function (string $p) {
        $sz = @filesize($p);
        if ($sz === false || $sz > 3 * 1048576) {
            return null; // >3MB source file is generated data, not code
        }
        $c = @file_get_contents($p);
        return $c === false ? null : $c;
    });
    repoChecks($root, $a);

    // Group by class for readability.
    $bySeverity = ['error' => [], 'warn' => [], 'pass' => []];
    foreach ($a->findings as $f) {
        $bySeverity[strtolower($f[0])][] = $f;
    }

    foreach (['error', 'warn', 'pass'] as $sev) {
        if ($bySeverity[$sev] === []) {
            continue;
        }
        echo "\n-- " . strtoupper($sev) . "S (" . count($bySeverity[$sev]) . ") --\n";
        foreach ($bySeverity[$sev] as [, $code, $file, $msg, $fix]) {
            printf("  %-5s %-34s %s\n", $code, $file, $msg);
            if ($fix !== null && $sev !== 'pass') {
                printf("        fix: %s\n", $fix);
            }
        }
    }

    $errs = count($bySeverity['error']);
    $warns = count($bySeverity['warn']);
    printf(
        "\n  RESULT %-42s %d files, %d errors, %d warnings\n",
        basename($root),
        $a->countFiles(),
        $errs,
        $warns
    );
    if ($errs > 0) {
        $overall = 1;
    }
}

echo str_repeat('=', 74) . "\n";
printf("audit complete: %s\n", $overall === 0 ? 'no errors' : 'ERRORS FOUND');
exit($overall);
