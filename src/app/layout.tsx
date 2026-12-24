import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Link previews (Brian, 2026-11-15): title, description and the card from app/opengraph-image.tsx.
// ST-01 (2026-12-08): each page sets its own title ("Group settings | Split Tea"), so the tab says where you are and
// screen readers hear page changes (Next's route announcer only speaks when the title changes). Link previews keep the
// openGraph/twitter titles below.
const description = "Split costs with friends. Start with just your name, invite friends with a link, or try the demo. Free.";
export const metadata: Metadata = {
  metadataBase: new URL("https://split-tea.vercel.app"),
  title: { default: "Split Tea", template: "%s | Split Tea" },
  description,
  openGraph: { title: "Split Tea", description, siteName: "Split Tea", type: "website" },
  twitter: { card: "summary_large_image", title: "Split Tea", description },
};

export const viewport: Viewport = {
  // The page shrinks when the phone keyboard opens, so a focused box is never hidden behind it (Brian, 2026-11-22).
  interactiveWidget: "resizes-content",
  // Phone status bar matches the header: --color-brand-500 in globals.css, dark and light (checked by contrast.test.ts).
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c7360" },
    { color: "#0e7a63" },
  ],
};

// Profile > Appearance stores Light or Dark in a `theme` cookie (Auto = no cookie, follow the device). Applying it here,
// before the first paint, avoids a flash of the wrong colors. Reading it on the server would make every page dynamic.
const themeScript = `try{var m=document.cookie.match(/(?:^|; )theme=(light|dark)/);if(m)document.documentElement.dataset.theme=m[1]}catch(e){}`;

// ST-07 / ST-08 (2026-12-08): <html data-kbd> while the keyboard is in use (from a Tab press until the next mouse, touch or
// pen press). globals.css adds scroll padding only then, so Tab focus never hides under the sticky header or the phone's
// round + button, while taps, clicks, #anchor links and the phone keyboard scroll exactly as before.
const keyboardScript = `addEventListener("keydown",function(e){if(e.key==="Tab")document.documentElement.setAttribute("data-kbd","")},true);addEventListener("pointerdown",function(){document.documentElement.removeAttribute("data-kbd")},true)`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the theme script may add data-theme (and the keyboard script data-kbd) before React hydrates.
    <html lang="en" className={`${geistSans.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: keyboardScript }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
