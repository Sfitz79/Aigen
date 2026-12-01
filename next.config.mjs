/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '10mb' }, agentUpgrade: 'security' },
  reactStrictMode: false,
  typescript: { ignoreBuildErrors: true },
  compiler: { styledComponents: true },
  turbopack: { root: process.cwd() },
  async rewrites() {
    // TikTok's URL-prefix verification requests the exact URL shown in the
    // developer portal — INCLUDING the trailing slash
    // (https://aigen.pctechguy.app/tik_tok_verify.html/) — and does not follow
    // Next's default 308 trailing-slash redirect. skipTrailingSlashRedirect
    // (top-level) lets this rewrite serve BOTH spellings with HTTP 200 and the
    // same signature body.
    return [
      {
        source: '/tik_tok_verify.html/',
        destination: '/tik_tok_verify.html',
      },
    ];
  },
  skipTrailingSlashRedirect: true,

  /*
   * Customer lead data must be present in the deployed function.
   *
   * Measured 2026-10-01: src/data/leads.csv was NOT emitted into .next after a
   * build. Next.js output file tracing only follows static analysis, so a
   * path.join(process.cwd(), ...) built from a variable is invisible to it.
   * The result would have compiled cleanly, deployed cleanly, and returned an
   * EMPTY lead list in production - a silent wrong answer, not an error.
   *
   * Forced in explicitly. Verified after each build by checking the file is
   * present in .next before deploying.
   */
  outputFileTracingIncludes: {
    '/*': ['./src/data/leads.csv'],
    '/api/leads': ['./src/data/leads.csv'],
  },
};

export default nextConfig;

