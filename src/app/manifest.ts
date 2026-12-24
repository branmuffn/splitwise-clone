import type { MetadataRoute } from "next";

// Install to the home screen (Brian, 2026-12-20: offline versions). public/sw.js keeps the pages for offline use.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Split Tea",
    short_name: "Split Tea",
    description: "Split costs with friends. Works offline: changes are sent when you're back online.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f6",
    theme_color: "#0e7a63",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
