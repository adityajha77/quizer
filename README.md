# MCQ Quizer

Upload a file of multiple-choice questions and take a random, timed test from it.

## Run it
```
npm install
npm run dev
```
Open http://localhost:3000. Use `npm run build` and `npm start` for the production version.

## What it reads
PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx, .xls), CSV, text, Markdown, HTML, RTF, JSON, photos and scanned PDFs, or pasted text. Old .doc and .ppt files need saving as .docx, .pptx or PDF first.

Answers can be beside the question at the right, on their own line, marked in the options (bold, tick, star), in a table column, or in a key at the end. Questions with no answer in the file are flagged, and you set the answer yourself.

Photos and scans need an internet connection the first time, because the text reader downloads its language data.

## Optional AI reader
For layouts the built-in reader cannot follow. Copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`. A "Read with AI" button then appears when a file is hard to read. Each use is billed to that key. Without a key, everything else works.

The usage limits are kept in memory for each server. On a host with several servers, also set a spending limit in the Claude Console.

## Your data
Question sets, scores and mistakes are saved in the browser. Clearing browser data deletes them. History has a backup file you can save and restore.

## Visitor counts
Vercel Web Analytics counts page views. It never receives uploaded files, questions or scores. Turn it on once in the Vercel project under Analytics. It only counts on the deployed site.

## Tests
```
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e
```
The browser tests use the Chrome installed on the computer.
