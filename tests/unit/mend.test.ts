import { describe, expect, it } from "vitest";
import { toLine } from "@/lib/extract/lines";
import { mendBreaks, mendMarks, mendWords } from "@/lib/extract/mend";
import { extractFromBlocks } from "@/lib/extract/pipeline";

const lines = (...t: string[]) => t.map((x) => toLine(x));
const text = (l: { text: string }[]) => l.map((x) => x.text);

describe("joined letters that a PDF does not name", () => {
  it("names each shape from the words it appears in", () => {
    const fi = "\uE100", th = "\uE101", fl = "\uE102", ff = "\uE103";
    expect(text(mendMarks(lines(`the main bene${fi}t`, `a text ${fi}le`, `${th}e degree`, `data ${fl}ow`, `likely to a${ff}ect others`)))).toEqual(["the main benefit", "a text file", "The degree", "data flow", "likely to affect others"]);
  });
  it("shows a gap instead of guessing when no word settles it", () => {
    expect(text(mendMarks(lines("qu\uE100zzk", "\uE101 a bullet")))).toEqual(["qu\uFFFDzzk", "  a bullet"]);
  });
  it("keeps the bold marks lined up with the longer text", () => {
    const [l] = mendMarks([{ text: "bene\uE100t x", em: [..."bene\uE100t x"].map((c) => c === "x") }]);
    expect(l.text).toBe("benefit x");
    expect(l.em.indexOf(true)).toBe(8);
    expect(l.em).toHaveLength(l.text.length);
  });
});

describe("text copied from such a PDF, where the letters are gone", () => {
  it("puts them back", () => {
    expect(mendWords(["Functions and data ow", "A text le", "e degree of dependency", "speci\u0063 rules", "Eective"])).toEqual(["Functions and data flow", "A text file", "The degree of dependency", "specific rules", "Effective"]);
    expect(mendWords(["Data ow only"])).toEqual(["Data flow only"]);
  });
  it("leaves other text alone", () => {
    for (const t of [["le monde", "les"], ["e is irrational"], ["ow", "nite"], ["Which species is full"]]) expect(mendWords(t)).toEqual(t);
  });
  it("never changes a real word, even in a damaged file", () => {
    const real = "species full bring arm armed stay tracking utter breed elder owing led e is irrational";
    expect(mendWords(["data ow", real])[1]).toBe(real);
  });
  it("works through the paste box", () => {
    const { questions } = extractFromBlocks([{ type: "lines", lines: lines(..."What is structured design primarily based on?\nA. Functions and data ow\nB. Objects and classes\nC. Design patterns only\nD . User interfaces only\nANSWER: A".split("\n")) }]);
    expect(questions).toHaveLength(1);
    expect(questions[0].options).toEqual(["Functions and data flow", "Objects and classes", "Design patterns only", "User interfaces only"]);
    expect(questions[0].answer).toEqual([0]);
  });
});

describe("words cut at the end of a line", () => {
  it("rejoins a word used elsewhere and leaves normal breaks", () => {
    const l = lines("depends on the implementatio", "n of a module", "the implementation of it", "a line that ends", "here is another");
    expect(text(mendBreaks(l, () => true)).slice(0, 2)).toEqual(["depends on the implementation", "of a module"]);
    expect(text(mendBreaks(l, () => true)).slice(3)).toEqual(["a line that ends", "here is another"]);
    expect(text(mendBreaks(l, () => false))[0]).toBe("depends on the implementatio");
  });
});
