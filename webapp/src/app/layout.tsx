import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoxSort",
  description: "Capture voice notes, convert to audio files, and categorize voice profiles automatically."
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
