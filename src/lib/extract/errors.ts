/** An error written for the person using the app: what went wrong and how to fix it. */
export class ExtractError extends Error {
  constructor(
    public code: "old_office" | "password" | "damaged" | "unsupported" | "too_large" | "empty" | "ocr_failed",
    message: string,
    public fix: string,
  ) {
    super(message);
    this.name = "ExtractError";
  }
}
