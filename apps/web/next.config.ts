import type { NextConfig } from "next";
import path from "node:path";

const MONOREPO_ROOT = path.join(__dirname, "../..");

/** The House API (tables, events, onboarding, the seat relay). */
const HOUSE = process.env.HOUSE_URL ?? "http://127.0.0.1:8787";

const nextConfig: NextConfig = {
  transpilePackages: ["@oxturn/sdk"],
  outputFileTracingRoot: MONOREPO_ROOT,
  async rewrites() {
    return [{ source: "/api/house/:path*", destination: `${HOUSE}/api/:path*` }];
  },
  turbopack: {
    root: MONOREPO_ROOT,
  },
};

export default nextConfig;
