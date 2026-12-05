import type { NextConfig } from "next"

// The Copilot SDK finds its native runtime, and koffi its FFI binding, by building a path at run
// time, so the tracer cannot see them. /api/mind lists exactly the Linux files the in-process
// runtime loads (found by removing files until the local probe broke: the wrapper, runtime.node,
// definitions and preloads); the rest of the platform package (launcher, ripgrep, plugins,
// schemas) is left out. runtime.node is 188 MB of the 250 MB a Vercel function may hold.
// No other route needs the SDK: on Vercel the tick reaches the mind over HTTP (lib/mind/copilot.ts).
const SDK = [
  "./node_modules/@microsoft/copilot-sdk/package.json",
  "./node_modules/@microsoft/copilot-sdk/dist/**/*.js",
  "./node_modules/@microsoft/copilot-sdk/dist/**/*.json",
  "./node_modules/@microsoft/copilot-sdk-linux-x64/package.json",
  "./node_modules/@microsoft/copilot-sdk-linux-x64/prebuilds/linux-x64/runtime.node",
  "./node_modules/@microsoft/copilot-sdk-linux-x64/prebuilds/linux-x64/copilot-runtime",
  "./node_modules/@microsoft/copilot-sdk-linux-x64/definitions/**/*",
  "./node_modules/@microsoft/copilot-sdk-linux-x64/preloads/**/*",
  "./node_modules/koffi/package.json",
  "./node_modules/koffi/*.js",
  "./node_modules/koffi/*.cjs",
  "./node_modules/koffi/src/koffi/*.js",
  "./node_modules/koffi/src/koffi/*.cjs",
  "./node_modules/koffi/src/koffi/src/*.cjs",
  "./node_modules/koffi/src/koffi/src/*.js",
  "./node_modules/koffi/LICENSE.txt",
  "./node_modules/@koromix/koffi-linux-x64/**/*",
  "./node_modules/lossless-json/**/*",
  "./node_modules/vscode-jsonrpc/**/*.js",
  "./node_modules/vscode-jsonrpc/package.json",
  "./node_modules/zod/**/*.js",
  "./node_modules/zod/**/*.cjs",
  "./node_modules/zod/package.json",
]
const NO_SDK = ["./node_modules/@microsoft/**/*", "./node_modules/koffi/**/*", "./node_modules/@koromix/**/*"]

const nextConfig: NextConfig = {
  serverExternalPackages: ["@microsoft/copilot-sdk", "koffi"],
  outputFileTracingIncludes: { "/api/mind": SDK },
  outputFileTracingExcludes: {
    "/api/tick": NO_SDK,
    "/api/health": NO_SDK,
    "/((?!api/mind).*)": NO_SDK,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "x-content-type-options", value: "nosniff" },
          { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
          { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
          { key: "x-frame-options", value: "DENY" },
        ],
      },
    ]
  },
}

export default nextConfig
