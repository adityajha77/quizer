export type Flag =
  | "no-answer" // the file gave no answer we could match
  | "few-options" // fewer than two options were found
  | "answer-guess" // the answer came from a weak hint, such as bold text
  | "missing-option" // the option letters skip one, such as A, B, D
  | "no-text" // options were found without a question
  | "duplicate"
  | "reworded" // the AI reader changed the wording
  | "image"; // the question seems to point at a picture

export interface ParsedQuestion {
  num?: number;
  text: string;
  options: string[];
  /** Indexes into options. Empty when the file gave no answer. */
  answer: number[];
  explanation?: string;
  flags: Flag[];
}

export interface Extraction {
  questions: ParsedQuestion[];
  /** Lines that could not be placed in any question. */
  leftover: string[];
}

export interface Question extends ParsedQuestion {
  id: string;
  bankId: string;
  order: number;
}
