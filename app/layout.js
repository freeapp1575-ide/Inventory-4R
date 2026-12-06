import "./globals.css";

export const metadata = {
  title: "INVENTORY SPAREPART 4R",
  description: "Database Spare Part 4R (1.279 Item) — Google Sheets + Vercel"
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body className="bg-[#f4f6f9] text-[#34395e] antialiased">{children}</body>
    </html>
  );
}
