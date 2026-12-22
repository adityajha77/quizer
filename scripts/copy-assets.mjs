// Copies browser workers out of node_modules so they are served from our own origin.
import { cpSync, existsSync, mkdirSync } from "node:fs";

const files = [
  ["node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/vendor/pdf.worker.min.mjs"],
  ["node_modules/pdfjs-dist/cmaps", "public/vendor/cmaps"],
  ["node_modules/pdfjs-dist/standard_fonts", "public/vendor/standard_fonts"],
  ["node_modules/pdfjs-dist/wasm", "public/vendor/wasm"],
];
mkdirSync("public/vendor", { recursive: true });
for (const [from, to] of files) if (existsSync(from)) cpSync(from, to, { recursive: true });
