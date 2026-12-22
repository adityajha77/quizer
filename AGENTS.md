# Instructions for any AI working on this project

This file is for every AI assistant: Claude, ChatGPT and Codex, Gemini and Antigravity, Copilot, Cursor, or a plain chat model given this file. Read all of it before you change anything. If a request conflicts with this file, the owner's request in chat wins. Ask when something is unclear instead of guessing.

## The owner
Aditya Kumar Jha (GitHub `adityajha77`, portfolio https://adityakrjha.vercel.app/). Full stack developer and competitive programmer (Codeforces Specialist). Writes short messages, often in capitals; read them for intent, not tone.

What the owner wants every time:
- **Finish the whole request.** Messages often list several things. Do every one, then say what you did for each, in the same order.
- **Show, don't claim.** Run the project and look at the result. For a UI: a phone (390 px) and a desktop (1440 px), in light and dark mode. Only then say it works.
- **Never break what already works.** Re-check what you did not mean to touch.
- **Plain answers.** Say what changed and where, in short sentences. No hype.
- **Git:** commit and push only when asked. Never add an AI co-author or "Generated with" line to commits. The author is the owner's own git identity.
- **Privacy:** never put the owner's email or other private details in code, commits or requests to outside services.

## The project
MCQ Quizer. People upload a question file in any layout (PDF, Word, Excel, PowerPoint, text, photo), the app reads the exact questions, options and answers, and builds a random, timed test with a score and a list of repeated mistakes. Most people use it on a phone. Not deployed yet, no repository yet.

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, Radix, Motion, Dexie (IndexedDB), Zod, pdfjs-dist, mammoth, SheetJS, tesseract.js, Anthropic SDK (optional AI reader), Vitest, Playwright.

Commands:
- `npm install`
- `npm run dev`, then open http://localhost:3000
- `npm run typecheck`, `npm run lint`, `npm test`, then `npm run build`, before saying anything is done
- `npm run e2e` needs a build first. It uses the installed Chrome and starts port 3100. If an old server holds that port, stop it, or the tests run against the old build
- `public/vendor` is copied from `pdfjs-dist` by `scripts/copy-assets.mjs`. Never edit it by hand

## Rules that must not break
- **Never invent an answer.** A question with no known answer is flagged and stays out of tests until the user sets one.
- **Keep the exact wording** of questions and options.
- Files stay on the device. Content is sent out only when the user taps "Read with AI".
- A wide gap becomes a tab in `lines.ts`. A lone letter after it, at the right of a question, is the answer. "Vitamin B" with one space is not.

## Where things are
- `src/lib/extract/`: file to lines (`readers/`), then `parse-text.ts` or `parse-table.ts`, answers in `answers.ts` and `answer-key.ts`, joined in `pipeline.ts`
- `src/lib/extract/mend.ts`: puts back "fi", "fl", "ff" and "Th" where a PDF lost them. It must never change a real word
- `src/lib/pond/`: the fish behind every page. It must never slow the page down
- `src/lib/quiz/engine.ts`: random pick, option shuffle, scoring, timer, mistakes. Pure functions
- `src/lib/db.ts`: everything saved in the browser, plus backup and restore
- `src/app/api/extract/route.ts`: the optional AI reader. Off without `ANTHROPIC_API_KEY`
- `src/app/`: screens. `src/components/`: shared UI
- `tests/unit/`, `tests/e2e/`: tests
- `DESIGN.md`: read it before any UI change

## How to support a new file layout
1. Add the layout as a failing test in `tests/unit/parse-text.test.ts` (or `files.test.ts` for a file type), with the exact questions, options and answers.
2. Change the smallest rule in `src/lib/extract/` that makes it pass.
3. Run every unit test. A fix for one layout often breaks another.

## Design rules (from the owner's design taste notes)
Strict, unless the project's `DESIGN.md` lists an exception the owner asked for.
- Layout, type, colour, spacing and components first. One or two font families. Mostly neutral colour with **one accent**. Spacing on a scale: 4 8 12 16 24 32 48 64 96.
- Headlines weight 600, tight tracking, line height 1.0 to 1.15. Body line height 1.45 to 1.5. Weight never changes on hover or selection.
- One primary action per view, and it is the strongest-looking control.
- Cards: a 1 px ring and one soft shadow. Radii 14 to 16 on cards, 10 on controls; inner radius = outer minus padding.
- Page background: the koi pond the owner asked for, described in `DESIGN.md`, and nothing else. No gradients, grids, dots or glows on top of it. No coloured glow on cards or controls. Blue is never the default primary.
- Motion explains what changed. Critically damped springs, no bounce on controls, no hover scale, no parallax or scroll hijacking. Respect `prefers-reduced-motion` everywhere.
- Hover may reveal, but it never moves neighbours.
- Every control comes from a primitive library (Radix, Base UI, React Aria). Never hand-write ARIA roles like `role="switch"` on a `div`.
- Changing numbers use `tabular-nums` and roll their digits. Copy buttons show "Copied" then reset. Pressed buttons move 1 px or scale to 97%.
- Never: gradient headlines, icons in tiles, eyebrow pills, emoji in UI, "Get started", "Learn more", "Book a demo", "No credit card required", or a coloured left border for emphasis.
- Every page works on a 375 px phone with no sideways scroll, and in dark mode.
- UX laws to apply: group related things (proximity), same role looks the same (similarity), big targets near the eye (Fitts), few choices with a recommended one (Hick), familiar patterns (Jakob), feedback within 400 ms (Doherty), a strong final moment (peak-end).

## Copy rules
- Sentence case. Outcome first, specific and checkable.
- No em dashes, no exclamation marks, no emoji.
- Buttons name the action ("Copy code", "Update card"), never "Click here" or "Learn more".
- No hype words: seamless, supercharge, unlock, blazing, cutting-edge, effortless, revolutionize, AI-powered.
- API errors are a code, a human message and a fix. CLI output says what is missing, where, and the command that fixes it.

## Accessibility floor
Keyboard works everywhere, visible focus rings, 4.5:1 text contrast in both themes, every control has a name, touch targets at least 44 px.

## Before you say "done"
- [ ] Typecheck, lint, tests and build pass (whichever the project has).
- [ ] UI checked at 390 px and 1440 px, light and dark, with no console errors and no sideways scroll.
- [ ] Reduced motion still makes sense.
- [ ] Copy follows the rules above.
- [ ] `DESIGN.md` (or this file) updated if a decision changed.
- [ ] Every item in the owner's message is done, or you said clearly why not.
- [ ] The Ayushman Bharat sample (answer letter at the right) still reads correctly.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
