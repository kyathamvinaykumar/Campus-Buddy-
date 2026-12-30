import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Nodemailer and the Anthropic SDK run only in route handlers / server actions.
  serverExternalPackages: ["nodemailer", "skulpt", "quickjs-emscripten", "typescript"],
  // The Arena starts a separate worker at runtime. Include its interpreter
  // assets in serverless output tracing as well as in local builds.
  outputFileTracingIncludes: {
    "/api/arena/**": [
      "./scripts/arena-worker.cjs",
      "./node_modules/skulpt/**/*",
      "./node_modules/jsbi/**/*",
      "./node_modules/quickjs-emscripten/**/*",
      "./node_modules/@jitl/**/*",
      "./node_modules/typescript/**/*",
    ],
    "/api/exec": [
      "./scripts/arena-worker.cjs",
      "./node_modules/skulpt/**/*",
      "./node_modules/jsbi/**/*",
      "./node_modules/quickjs-emscripten/**/*",
      "./node_modules/@jitl/**/*",
      "./node_modules/typescript/**/*",
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
