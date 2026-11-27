import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/auth";
import { CartProvider } from "@/components/cart";
import { I18nProvider } from "@/components/i18n";
import { Nav } from "@/components/nav";
import { THEME_SCRIPT, ThemeProvider } from "@/components/theme";

export const metadata: Metadata = {
  title: "ULGS · Universal LLM Gateway Switcher",
  description:
    "Switch Claude Code and 20 coding agents between 22 LLM providers in one click. Map Kimi, GLM, Gemini, DeepSeek or your local model onto Opus, Sonnet, Haiku and Fable. 3 days free, $11 lifetime.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: {
    title: "ULGS · One switch. Every model.",
    description: "Desktop app + CLI that rewires your coding agents to any LLM gateway. Try 3 days free, then $11 lifetime.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#06070b" },
    { media: "(prefers-color-scheme: light)", color: "#f4f1ea" },
  ],
  width: "device-width",
  initialScale: 1,
};

const FONTS =
  "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=Manrope:wght@400;500;700;800&family=Unbounded:wght@400;600;800;900" +
  "&family=Noto+Sans+Thai:wght@400;600;800;900&family=Noto+Sans+JP:wght@400;700;900&family=Noto+Sans+SC:wght@400;700;900" +
  "&family=Noto+Sans+KR:wght@400;700;900&family=Be+Vietnam+Pro:wght@400;600;800;900" +
  "&family=Noto+Sans+TC:wght@400;700;900&family=Noto+Sans+Devanagari:wght@400;600;800;900&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body className="grain">
        <ThemeProvider>
          <I18nProvider>
            <AuthProvider>
              <CartProvider>
                <Nav />
                {children}
              </CartProvider>
            </AuthProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
