import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Finance Secretary's Integrated Management System",
  description: "Finance Department, Government of Telangana",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-gray-800">{children}</body>
    </html>
  );
}
