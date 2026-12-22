import { z } from "zod";

export const AiResult = z.object({
  questions: z.array(
    z.object({
      number: z.number().int().nullable().describe("The question number printed in the document, or null"),
      question: z.string().describe("The question, copied word for word, without its number or answer"),
      options: z.array(z.string()).describe("The options in order, copied word for word, without their labels"),
      answers: z.array(z.string()).describe("Letters of the correct options by position (A is the first). Empty when the document does not give the answer"),
      explanation: z.string().nullable().describe("The explanation printed in the document, or null"),
    }),
  ),
  answerKey: z.array(z.object({ number: z.number().int(), answer: z.string() })).describe("Entries from a separate answer key, if this part of the document has one"),
});
export type AiResult = z.infer<typeof AiResult>;

export const MAX_TEXT = 14_000;
export const MAX_IMAGES = 2;
export const AiRequest = z.union([
  z.object({ text: z.string().min(1).max(MAX_TEXT + 2_000) }),
  z.object({ images: z.array(z.string().min(100).max(2_000_000)).min(1).max(MAX_IMAGES) }),
]);
