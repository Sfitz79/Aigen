import './globals.css';
import { Providers } from './providers.js';
import { OrganizationSchema } from '@/components/JsonLd';
import { getPrimaryDomain } from '@/lib/config';

const primary = getPrimaryDomain();

export const metadata = {
  title: {
    default: 'PCTG Marketing & Operations Suite - Aigen assisted',
    template: '%s | PCTG Marketing & Operations Suite',
  },
  description: 'UK custom PC retailer specialising in gaming and productivity builds with benchmark-tested components and price-to-performance guarantees.',
  keywords: ['custom PC', 'gaming PC', 'UK PC builder', 'custom computer', 'gaming build', 'PC retailer', 'benchmark tested', 'custom gaming PC UK'],
  authors: [{ name: 'PCTechGuy' }],
  creator: 'PCTechGuy Online',
  publisher: 'PCTechGuy Online',
  metadataBase: new URL(`https://${primary}`),
  openGraph: {
    type: 'website',
    locale: 'en_GB',
    siteName: 'PCTechGuy Online',
    title: 'PCTechGuy Online | Custom Gaming PCs UK',
    description: 'UK custom PC retailer specialising in gaming and productivity builds with benchmark-tested components.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PCTechGuy Online | Custom Gaming PCs UK',
    description: 'UK custom PC retailer with benchmark-tested builds and price-to-performance guarantees.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  alternates: {
    canonical: `https://${primary}`,
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="tiktok-developers-site-verification" content="xuS60dz1bSbAYUfYFEWSUKDymW1CxIpo" />
        <link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs.txt" />
      </head>
      <body className="bg-[#0B1016] text-[#E2E8F0] antialiased">
        <Providers>
          <OrganizationSchema />
          {children}
        </Providers>
      </body>
    </html>
  );
}
