import type React from "react"
import type { Metadata } from "next"
import { Analytics } from "@vercel/analytics/next"
import { Inter, JetBrains_Mono } from "next/font/google"
import "./globals.css"
import ThemeProvider from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { NavHeader } from "@/components/nav-header"
import { SoundProvider } from "@/components/nav-actions-context"

const siteTitle = "deadLetter - Where Messages Go to Rest"
const siteDescription = "Capture, inspect, and debug messages across protocols — email, Kafka, and more"

const fontSans = Inter({
  subsets: ["latin"],
  variable: "--font-sfv-sans",
  display: "swap",
})

const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-sfv-mono",
  display: "swap",
})

export const metadata: Metadata = {
  title: siteTitle,
  description: siteDescription,
  manifest: "/web/manifest.json",
  icons: {
    icon: [
      {
        url: "/web/favicon-32x32.png",
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: "/web/favicon-16x16.png",
        sizes: "16x16",
        type: "image/png",
      },
      {
        url: "/BlackBackgroundLogo.jpg",
        sizes: "192x192",
        type: "image/jpeg",
      },
    ],
    apple: [
      {
        url: "/web/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
    shortcut: ["/BlackBackgroundLogo.jpg"],
  },
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    images: ["/web/og-image.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/web/og-image.png"],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className={`${fontSans.variable} ${fontMono.variable} font-sans antialiased`}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <SoundProvider>
            <div className="flex h-screen w-screen flex-col overflow-hidden">
              <NavHeader />
              <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                {children}
              </main>
            </div>
            <Toaster position="bottom-right" richColors closeButton />
          </SoundProvider>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  )
}
