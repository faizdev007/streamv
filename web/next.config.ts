import type { NextConfig } from "next";
import fs from "fs";
import path from "path";

// Read NEXT_PUBLIC_API_URL from the single root .env file so only one .env is needed
function readRootEnvApiUrl(): string | undefined {
  if (process.env.NEXT_PUBLIC_API_URL !== undefined) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  const rootEnvPath = path.resolve(__dirname, "../.env");
  if (!fs.existsSync(rootEnvPath)) return undefined;
  const content = fs.readFileSync(rootEnvPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (trimmed.startsWith("NEXT_PUBLIC_API_URL=")) {
      return trimmed.slice("NEXT_PUBLIC_API_URL=".length).replace(/^["']|["']$/g, "");
    }
  }
  return undefined;
}

const apiUrl = readRootEnvApiUrl();

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  env: apiUrl !== undefined ? { NEXT_PUBLIC_API_URL: apiUrl } : {},
};

export default nextConfig;
