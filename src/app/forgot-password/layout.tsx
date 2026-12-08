import type { Metadata } from "next";

// ST-01: the page is a Client Component, which can't export metadata, so its title lives here. Adds no markup.
export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
