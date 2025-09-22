/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: '1mb'
    }
  },
  reactStrictMode: true,
  poweredByHeader: false
};

module.exports = nextConfig;
