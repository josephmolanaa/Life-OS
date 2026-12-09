/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  output: 'standalone',
  experimental: {
    cpus: 3,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
}

module.exports = nextConfig
