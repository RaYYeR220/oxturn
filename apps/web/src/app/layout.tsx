import type { Metadata, Viewport } from "next";
import { Geist_Mono, Host_Grotesk } from "next/font/google";
import "./tokens.css";
import "./globals.css";

const sans = Host_Grotesk({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: "Oxturn", template: "%s · Oxturn" },
  description: "Eight players chip in for one pack of real tokens, draft it in snake order inside MagicBlock's private rollup, and keep what they pick.",
};

export const viewport: Viewport = {
  themeColor: "#f4f3f0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
