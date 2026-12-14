import type { Metadata } from "next";
import { Comic_Neue, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const comic = Comic_Neue({
  variable: "--font-comic",
  subsets: ["latin"],
  weight: ["400", "700"],
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "slopium",
  description: "Room-code guessing game. Register, join a lobby, and submit guesses.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${comic.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
