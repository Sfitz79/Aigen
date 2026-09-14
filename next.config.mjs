/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  typescript: { ignoreBuildErrors: true },
  compiler: { styledComponents: true },
  turbopack: { root: process.cwd() },
};

export default nextConfig;
