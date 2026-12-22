import { describe, expect, it } from "vitest";
import { linesFromText } from "@/lib/extract/lines";
import { parseLines } from "@/lib/extract/parse-text";

const parse = (t: string) => parseLines(linesFromText(t)).questions;
const brief = (t: string) => parse(t).map((q) => [q.text, q.options, q.answer.map((a) => "ABCDEF"[a]).join("")]);

const AB = ["100 crore", "10.74 crore", "10.47 crore", "10.65 crore"];
const ABQ = "The Ayushman Bharat aims to target about .................... beneficiaries under the scheme?";

describe("answer on the right side", () => {
  it("reads the owner's sample", () => {
    expect(brief(` ${ABQ}                                       B\nA 100 crore\nB 10.74 crore \nC 10.47 crore\nD 10.65 crore`)).toEqual([[ABQ, AB, "B"]]);
  });
  it("works when the gap collapsed to one space, and across questions", () => {
    expect(
      brief(`${ABQ} B\nA 100 crore\nB 10.74 crore\nC 10.47 crore\nD 10.65 crore\nWhich city is the capital of India? D\nA Mumbai\nB Kolkata\nC Chennai\nD New Delhi\n\nA person who studies stars is called an ____ A\nA Astronomer\nB Biologist\nC Chemist\nD Doctor`),
    ).toEqual([
      [ABQ, AB, "B"],
      ["Which city is the capital of India?", ["Mumbai", "Kolkata", "Chennai", "New Delhi"], "D"],
      ["A person who studies stars is called an ____", ["Astronomer", "Biologist", "Chemist", "Doctor"], "A"],
    ]);
  });
  it("handles the letter on any line of a wrapped question", () => {
    const q = (a: string, b: string, c: string) => `The scheme was launched in the year 2018 and${a}\nit aims to cover how many${b}\nfamilies in India?${c}\nA 100 crore\nB 10.74 crore\nC 10.47 crore\nD 10.65 crore`;
    const want = [["The scheme was launched in the year 2018 and it aims to cover how many families in India?", AB, "C"]];
    expect(brief(q("      C", "", ""))).toEqual(want);
    expect(brief(q("", "      C", ""))).toEqual(want);
    expect(brief(q("", "", "      C"))).toEqual(want);
    expect(brief(q("\nC", "", ""))).toEqual(want);
  });
  it("keeps a question that really ends in a letter", () => {
    const [q] = parse("Citrus fruits are not rich in vitamin B\nA True for all\nB False for all\nC Only lemon\nD Only lime");
    expect(q.text).toBe("Citrus fruits are not rich in vitamin B");
    expect(q.answer).toEqual([]);
    expect(q.flags).toContain("no-answer");
    expect(brief("Carrots are rich in vitamin A        C\nA x1\nB x2\nC x3\nD x4")).toEqual([["Carrots are rich in vitamin A", ["x1", "x2", "x3", "x4"], "C"]]);
  });
  it("reads labels and text on separate lines, as some PDFs give them", () => {
    expect(brief("What is 2 + 2?\nB\nA\n3\nB\n4\nC\n5\nD\n6")).toEqual([["What is 2 + 2?", ["3", "4", "5", "6"], "B"]]);
  });
  it("numbered questions with the letter on the right", () => {
    expect(brief("1. First question?      B\nA one\nB two\nC three\nD four\n2. Second question?     D\nA one\nB two\nC three\nD four")).toEqual([
      ["First question?", ["one", "two", "three", "four"], "B"],
      ["Second question?", ["one", "two", "three", "four"], "D"],
    ]);
  });
});

describe("common layouts", () => {
  it("numbered with inline answers", () => {
    expect(brief("1. Capital of France?\na) Rome\nb) Paris\nc) Oslo\nd) Bern\nAns: b\n\n2) Largest planet?\n(a) Mars\n(b) Venus\n(c) Jupiter\n(d) Earth\nCorrect answer - (c)\nExplanation: It is a gas giant.\nIt has many moons.\n3. Next?\nA. x\nB. y\nAnswer: x")).toEqual([
      ["Capital of France?", ["Rome", "Paris", "Oslo", "Bern"], "B"],
      ["Largest planet?", ["Mars", "Venus", "Jupiter", "Earth"], "C"],
      ["Next?", ["x", "y"], "A"],
    ]);
  });
  it("keeps the explanation", () => {
    const [q] = parse("1. Q?\nA) a1\nB) b1\nAns: (b) Explanation: because\n");
    expect(q.explanation).toBe("because");
    const [r] = parse("1. Q?\nA) a1\nB) b1\nAns: B\nExplanation: line one\nline two\n2. R?\nA) c\nB) d\nAns A");
    expect(r.explanation).toBe("line one line two");
  });
  it("options on one line, and in two columns", () => {
    expect(brief("Q1. Capital of Spain? (a) Rome (b) Madrid (c) Oslo (d) Bern\nAnswer: (b)\nQ2. Pick two?\nA) one   C) three\nB) two   D) four\nAns: A, C\nQ.3 Third?\nA. red    B. green\nC. blue   D. pink\nAns. d")).toEqual([
      ["Capital of Spain?", ["Rome", "Madrid", "Oslo", "Bern"], "B"],
      ["Pick two?", ["one", "two", "three", "four"], "AC"],
      ["Third?", ["red", "green", "blue", "pink"], "D"],
    ]);
  });
  it("answer key at the end, in several shapes", () => {
    const body = "1. Q one?\nA) a\nB) b\nC) c\n2. Q two?\nA) d\nB) e\nC) f\n3. Q three?\nA) g\nB) h\nC) i\n";
    const want = ["B", "C", "A"];
    for (const key of ["Answer Key\n1-B 2-C 3-A", "Answers:\n1. B\n2. C\n3. A", "1. b  2. c  3. a", "ANSWER KEY\n1 2 3\nB C A", "Answers\n1) (b) since it is\n2) (c) because so\n3) (a) as such", "Answers\n1. b\n2. f\n3. g"])
      expect(brief(body + key).map((x) => x[2]), key).toEqual(want);
  });
  it("numbering that restarts per section", () => {
    const s = (x: string) => `1. ${x} one?\nA) a\nB) b\n2. ${x} two?\nA) c\nB) d\n`;
    expect(brief(`Section A\n${s("S")}Answer key: \n1-A 2-B\nSection B\n${s("T")}Answer key\n1-B 2-A`).map((x) => x[2])).toEqual(["A", "B", "B", "A"]);
    expect(brief(`Section A\n${s("S")}Section B\n${s("T")}Answer key\nSection A\n1-A 2-B\nSection B\n1-B 2-A`).map((x) => x[2])).toEqual(["A", "B", "B", "A"]);
  });
  it("numbered statements stay in the question", () => {
    const [q, r] = parse("5. Consider the following statements:\n1. Water boils at 100 C.\n2. Ice floats.\nWhich are correct?\n(a) 1 only\n(b) 2 only\n(c) Both 1 and 2\n(d) None\nAns: (c)\n6. Next one?\n(a) x\n(b) y\nAns: a");
    expect(q.text).toBe("Consider the following statements:\n1. Water boils at 100 C.\n2. Ice floats. Which are correct?");
    expect(q.options).toHaveLength(4);
    expect(r.num).toBe(6);
  });
  it("first question with statements", () => {
    const qs = parse("1. Consider:\n1. X is big.\n2. Y is small.\nWhich?\n(a) 1 only\n(b) 2 only\nAns: a\n2. Next?\n(a) x\n(b) y\nAns: b");
    expect(qs).toHaveLength(2);
    expect(qs[0].options).toEqual(["1 only", "2 only"]);
  });
  it("digit options, same and different numbering style", () => {
    expect(brief("1. First?\n1) aa\n2) bb\n3) cc\n4) dd\nAns: 3\n2. Second?\n1) ee\n2) ff\n3) gg\n4) hh\nAns: 1")).toEqual([
      ["First?", ["aa", "bb", "cc", "dd"], "C"],
      ["Second?", ["ee", "ff", "gg", "hh"], "A"],
    ]);
    expect(brief("Q1. First?\n1. aa\n2. bb\n3. cc\n4. dd\nAns: 3\nQ2. Second?\n1. ee\n2. ff\n3. gg\n4. hh\nAns: 1").map((x) => x[2])).toEqual(["C", "A"]);
  });
  it("marks on the correct option", () => {
    expect(brief("1. One?\nA) a\n*B) b\nC) c\n2. Two?\nA) d ✓\nB) e\nC) f\n3. Three?\nA) g\nB) h (correct)\nC) i\n4. Four?\nA) j\nB) k\n**C) l**").map((x) => [x[1], x[2]])).toEqual([
      [["a", "b", "c"], "B"],
      [["d", "e", "f"], "A"],
      [["g", "h", "i"], "B"],
      [["j", "k", "l"], "C"],
    ]);
  });
  it("Hindi", () => {
    expect(brief("प्रश्न 1. भारत की राजधानी क्या है?\n(क) मुंबई\n(ख) नई दिल्ली\n(ग) चेन्नई\n(घ) कोलकाता\nउत्तर: (ख)\nप्रश्न 2. सबसे बड़ा ग्रह?\n(a) मंगल\n(b) बृहस्पति\n(c) शुक्र\n(d) पृथ्वी\nउत्तर - b")).toEqual([
      ["भारत की राजधानी क्या है?", ["मुंबई", "नई दिल्ली", "चेन्नई", "कोलकाता"], "B"],
      ["सबसे बड़ा ग्रह?", ["मंगल", "बृहस्पति", "शुक्र", "पृथ्वी"], "B"],
    ]);
  });
  it("no labels: numbered, and split by blank lines", () => {
    expect(brief("1. Colour of the sky?\nRed\nBlue\nGreen\nAns: Blue\n2. Colour of grass?\nRed\nBlue\nGreen\nAns: Green")).toEqual([
      ["Colour of the sky?", ["Red", "Blue", "Green"], "B"],
      ["Colour of grass?", ["Red", "Blue", "Green"], "C"],
    ]);
    expect(brief("Colour of the sky?\nRed\nBlue\nGreen\nAnswer: Blue\n\nColour of grass?\nRed\nBlue\nGreen\nAnswer: Green").map((x) => x[2])).toEqual(["B", "C"]);
  });
  it("bullets, true or false, wrapped options", () => {
    expect(brief("1. Pick?\n• one\n• two\n• three\nAnswer: two")).toEqual([["Pick?", ["one", "two", "three"], "B"]]);
    expect(brief("1. The sun is a star. (True/False)\nAnswer: True\n2. The moon is a star.\nAnswer: False").map((x) => [x[1], x[2]])).toEqual([
      [["True", "False"], "A"],
      [["True", "False"], "B"],
    ]);
    expect(brief("What is it?\nA) a rather long option that runs on and\nwraps to a second line\nB) short\nAns: A\nNext question here?\nA) yes\nB) no\nAns: B")).toEqual([
      ["What is it?", ["a rather long option that runs on and wraps to a second line", "short"], "A"],
      ["Next question here?", ["yes", "no"], "B"],
    ]);
  });
  it("decimals and years are not question numbers", () => {
    expect(brief("1. Value of pi?\nA. 3.14\nB. 2.71\nAns: A\n2. Year of independence?\nA. 1947\nB. 1950\nAns: A")).toHaveLength(2);
    expect(brief("Value?\nA 3.14\nB 2.71\nC 1.41\nD 1.73\nYear?\nA 1947\nB 1950\nC 1930\nD 1920").map((x) => x[1])).toEqual([["3.14", "2.71", "1.41", "1.73"], ["1947", "1950", "1930", "1920"]]);
  });
  it("never invents an answer, and finds nothing in prose", () => {
    const [q] = parse("1. Unknown?\nA) a\nB) b\nC) c\nD) d");
    expect(q.answer).toEqual([]);
    expect(q.flags).toEqual(["no-answer"]);
    expect(parse("Dear team,\n\nThe meeting moved to Friday. Please bring your notes.\nWe will talk about budgets.\nLunch is provided.\n\nThanks,\nSam")).toEqual([]);
  });
});

describe("messier files", () => {
  const right = (gap: string, blank = "\n") =>
    [`Scheme launched in 2018 covers how many families${gap}B`, "A 100 crore", "B 10.74 crore", "C 10.47 crore", "D 10.65 crore", `The scheme gives cover of ............ per family${gap}A`, "A Rs 5 lakh", "B Rs 2 lakh", "C Rs 1 lakh", "D None of these", `A child gets the BCG vaccine at${gap}C`, "A 6 weeks", "B 9 months", "C Birth", "D 5 years"].join(blank);
  const want = [
    ["Scheme launched in 2018 covers how many families", ["100 crore", "10.74 crore", "10.47 crore", "10.65 crore"], "B"],
    ["The scheme gives cover of ............ per family", ["Rs 5 lakh", "Rs 2 lakh", "Rs 1 lakh", "None of these"], "A"],
    ["A child gets the BCG vaccine at", ["6 weeks", "9 months", "Birth", "5 years"], "C"],
  ];
  it("right-side answers with tabs, spaces, and a blank line after every line", () => {
    expect(brief(right("\t"))).toEqual(want);
    expect(brief(right("          "))).toEqual(want);
    expect(brief(right("\t\t", "\n\n"))).toEqual(want);
    expect(brief(right("\t(") .replace(/\t\(([ABC])/g, "\t($1)"))).toEqual(want);
  });
  it("right-side answers with a title, headings and page numbers in between", () => {
    const t = right("\t").split("\n");
    t.splice(10, 0, "Page 2 of 9");
    t.splice(5, 0, "", "Chapter 2: Vaccines", "");
    expect(brief(["NATIONAL HEALTH PROGRAMMES", "", ...t].join("\n"))).toEqual(want);
  });
  it("lowercase labels, options over two lines, and options two per row", () => {
    expect(brief("Which is a vector disease?\tb\na Scurvy\nb Malaria\nc Goitre\nd Rickets")).toEqual([["Which is a vector disease?", ["Scurvy", "Malaria", "Goitre", "Rickets"], "B"]]);
    expect(brief("Which is a vector disease?\tB\nA Scurvy\tB Malaria\nC Goitre\tD Rickets\nWhich is a deficiency?\tD\nA Malaria\tB Dengue\nC Zika\tD Scurvy")).toEqual([
      ["Which is a vector disease?", ["Scurvy", "Malaria", "Goitre", "Rickets"], "B"],
      ["Which is a deficiency?", ["Malaria", "Dengue", "Zika", "Scurvy"], "D"],
    ]);
  });
  it("answer after a wrapped option, and square brackets", () => {
    expect(brief("Q.1 Pick the best [Ans: C]\n[A] one\n[B] two\n[C] three\nQ.2 Pick again\n[A] one\n[B] two\n[C] three\n[Ans: A]").map((x) => x.slice(1))).toEqual([
      [["one", "two", "three"], "C"],
      [["one", "two", "three"], "A"],
    ]);
  });
  it("assertion and matching questions keep their lines", () => {
    const [q] = parse("12. Match the list:\nP. Iron\nQ. Iodine\n(i) Goitre\n(ii) Anaemia\n(a) P-ii, Q-i\n(b) P-i, Q-ii\nAns: a");
    expect(q.options).toEqual(["P-ii, Q-i", "P-i, Q-ii"]);
    expect(q.text).toContain("Goitre");
  });
  it("five options, roman options", () => {
    expect(brief("1. Pick?\n(i) one\n(ii) two\n(iii) three\n(iv) four\nAns: (iii)\n2. Pick?\nA. a1\nB. b1\nC. c1\nD. d1\nE. e1\nAnswer: E").map((x) => x[2])).toEqual(["C", "E"]);
  });
  it("keeps a blank at the start of a numbered question", () => {
    expect(brief("1. ........ is the capital of India.\tB\nA Mumbai\nB New Delhi\n2 -------- is a colour.\tA\nA Red\nB Seven").map((x) => x[0])).toEqual(["........ is the capital of India.", "-------- is a colour."]);
  });
  it("long wrapped statements stay inside their question", () => {
    const t = "1 Capital of India?\nA Mumbai\nB New Delhi\tB\n\n2 Consider the statements about the plan:\n1. It was started to give every family in the\ncountry a safe house with\nwater and light\n2. It is paid for by the centre\nand the states.\nA 1 only\nB 2 only\tC\nC Both 1 and 2\nD None";
    const qs = brief(t);
    expect(qs).toHaveLength(2);
    expect(qs[1].slice(1)).toEqual([["1 only", "2 only", "Both 1 and 2", "None"], "C"]);
  });
  it("statements and options that use the same letters", () => {
    expect(brief("1. Read both and choose:\na) Water is wet.\nb) Fire is cold.\n(a) Statement (a) is true; statement (b) is false\n(b) Both are true\n(c) Statement (a) is false; statement (b) is true\n(d) Both are false\nAns: a")).toEqual([
      ["Read both and choose:\na) Water is wet.\nb) Fire is cold.", ["Statement (a) is true; statement (b) is false", "Both are true", "Statement (a) is false; statement (b) is true", "Both are false"], "A"],
    ]);
  });
  it("300 questions stay fast", () => {
    const t = Array.from({ length: 300 }, (_, i) => `Question number ${i} asks what is right?\t${"ABCD"[i % 4]}\nA p${i}\nB q${i}\nC r${i}\nD s${i}`).join("\n");
    const start = performance.now();
    const qs = parse(t);
    expect(qs).toHaveLength(300);
    expect(qs.every((q, i) => q.answer[0] === i % 4)).toBe(true);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
