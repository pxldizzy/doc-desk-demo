import type { NextConfig } from "next";

const config: NextConfig = {
  // Fictional files that the server opens by itself: demo invoices, their recorded answers, measured documents.
  outputFileTracingIncludes: { "/**": ["./test-invoices/*.{pdf,jpg}", "./tests/fixtures/ai/*.json", "./benchmark/{tuning,final,second}/*.{pdf,jpg}"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};
export default config;
