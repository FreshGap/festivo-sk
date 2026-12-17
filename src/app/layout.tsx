import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FESTIVO.SK | Partner pre modernú samosprávu – VZN, smernice, PHSR, procesy a IT podpora",
  description:
    "Komplexné služby pre slovenské obce a mestá. Tvorba a aktualizácia VZN, účtovné a interné smernice, PHSR, správa nájomných bytov (ŠFRB), AI Diagnostika, GDPR kontrola a Digitálny strážca lehôt a revízií.",
  icons: {
    icon: "/festivo-icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="sk">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen flex flex-col selection:bg-teal-600 selection:text-white">
        {children}
      </body>
    </html>
  );
}
