import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Archivo, Figtree, Mukta } from "next/font/google";
import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { Nav } from "@/components/nav";
import { Pond } from "@/components/pond";
import { ToastProvider } from "@/components/toast";
import "./globals.css";

const latin = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-latin" });
const display = Archivo({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-display" });
const deva = Mukta({ subsets: ["devanagari"], weight: ["400", "500", "600"], variable: "--font-deva", preload: false });

export const metadata: Metadata = {
  title: "MCQ Quizer",
  description: "Upload a file of multiple-choice questions and take a timed test from it.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#8fd4f5",
};

const theme = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;if(localStorage.getItem("fish")==="off")document.documentElement.dataset.fish="off"}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${latin.variable} ${display.variable} ${deva.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
      </head>
      <body>
        <Pond />
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <Nav />
            {children}
          </ToastProvider>
        </MotionConfig>
        <Analytics />
      </body>
    </html>
  );
}
