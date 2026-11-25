import type { NextConfig } from "next";

// LLMGW_EXPORT=1 builds a static site into out/ for the packaged desktop app.
const exporting = process.env.LLMGW_EXPORT === "1";

const nextConfig: NextConfig = {
  devIndicators: false,
  ...(exporting ? { output: "export", images: { unoptimized: true } } : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
