import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Inter } from 'next/font/google';
import './globals.css';
import Sidebar from '@/components/Sidebar';
import MobileBottomNav from '@/components/MobileBottomNav';
import PwaRegister from '@/components/PwaRegister';
import AppSplashLoader from '@/components/AppSplashLoader';
import SeasonalSnowOverlay from '@/components/SeasonalSnowOverlay';
import GlobalActiveStudyGuard from '@/components/GlobalActiveStudyGuard';
import { ThemeProvider } from '@/context/ThemeContext';
import { NavigationProvider } from '@/context/NavigationContext';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Evolve - Personal AI Platform',
  description:
    'Your personal AI-powered life operating system for notes, tasks, finance, habits, and focus.',
  manifest: '/manifest.json?v=2',
  icons: {
    icon: [
      { url: '/favicon.ico?v=2', sizes: 'any' },
      { url: '/icon-192.png?v=2', type: 'image/png', sizes: '192x192' },
      { url: '/icon-512.png?v=2', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/icon-192.png?v=2',
    apple: [
      { url: '/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png' },
      { url: '/apple-touch-icon-precomposed.png?v=2', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Evolve',
  },
};

export const viewport: Viewport = {
  themeColor: '#070b14',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

/**
 * Root Next.js App Router layout.
 * Reads the per-request CSP nonce header, prevents first-paint theme flash with
 * a nonced inline bootstrap script, and wraps every route in global providers
 * (PWA installer, theme, splash screen, shared navigation/notifications, and study guard).
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = headers().get('x-nonce') || undefined;

  return (
    <html lang="en" className={`${inter.variable} dark`} suppressHydrationWarning>
      <head>
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2" />
        <link rel="apple-touch-icon-precomposed" sizes="180x180" href="/apple-touch-icon.png?v=2" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=2" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png?v=2" />
        <link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png?v=2" />
        <link rel="manifest" href="/manifest.json?v=2" />
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('bibo_user_theme');var g=localStorage.getItem('bibo_user_gender');if(!t){t=(g==='female')?'rose-aura':'midnight-pulse';}var m={'midnight-pulse':'theme-midnight','forest-gravity':'theme-forest','violet-dream':'theme-violet','rose-aura':'theme-rose'};var c=m[t]||'theme-midnight';document.documentElement.classList.add(c);document.documentElement.setAttribute('data-theme',t);if(t==='violet-dream'||t==='rose-aura'||g==='female'){document.documentElement.classList.add('theme-female');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen bg-[#0f172a] font-sans text-slate-200 antialiased">
        <PwaRegister />
        <ThemeProvider>
          <AppSplashLoader />
          <SeasonalSnowOverlay />
          <NavigationProvider>
            <GlobalActiveStudyGuard />
            <div className="flex h-[100dvh] overflow-hidden flex-col lg:flex-row">
              <Sidebar />
              <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-24 lg:pb-6 relative z-0">
                <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
                  {children}
                </div>
              </main>
            </div>
            <MobileBottomNav />
          </NavigationProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
