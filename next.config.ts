import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/dashboard/minister",
        destination: "/dashboard/secretary",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
