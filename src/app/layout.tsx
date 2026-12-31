import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'حاسبة الذهب والشركاء | Sudan Gold Calculator',
  description: 'تطبيق متكامل وتفاعلي لحسابات تجارة الذهب، أسعار الصرف، وتوزيع أرباح الشركاء وفق الأوزان والكسر بالسودان.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'حاسبة الذهب',
  },
  icons: {
    icon: '/pwa-192x192.png',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#020617',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              // Service Worker في نسخة الإنتاج فقط — حتى لا تُخزَّن نسخة قديمة
              // أثناء التطوير المحلي.
              if ('serviceWorker' in navigator && ${JSON.stringify(process.env.NODE_ENV === 'production')}) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function(err) {
                    console.log('SW reg error: ', err);
                  });
                });
              }
            `,
          }}
        />
      </head>
      <body className="bg-slate-950 text-slate-100 antialiased select-none selection:bg-amber-500 selection:text-slate-950 min-h-screen">
        {process.env.VERCEL_ENV === 'preview' && (
          <div role="status" style={{ background: '#78350f', color: '#fef3c7', padding: '10px', textAlign: 'center', fontWeight: 700 }}>
            نسخة اختبار معزولة — ليست بيانات الإنتاج الحالية. لا تسجل عمليات مالية حقيقية هنا.
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
