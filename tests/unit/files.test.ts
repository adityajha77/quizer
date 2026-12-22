import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import JSZip from "jszip";
import { DOMParser as Dom } from "linkedom";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { extractFromBlocks } from "@/lib/extract/pipeline";
import { readFileBytes, sniff } from "@/lib/extract/readers/files";
import { readPdfDocument } from "@/lib/extract/readers/pdf";

beforeAll(() => {
  globalThis.DOMParser = Dom as unknown as typeof DOMParser;
});

const Q = "The Ayushman Bharat aims to target about .................... beneficiaries under the scheme?";
const AB = ["100 crore", "10.74 crore", "10.47 crore", "10.65 crore"];
const CITY = ["Mumbai", "Kolkata", "Chennai", "New Delhi"];
const WANT = [
  [Q, AB, "B"],
  ["Which city is the capital of India?", CITY, "D"],
  ["Oranges are a rich source of vitamin C", ["True", "False", "Partly", "Unknown"], "A"],
];

async function read(bytes: Uint8Array, name: string) {
  const { blocks } = await readFileBytes(bytes, name, sniff(bytes, name));
  return extractFromBlocks(blocks).questions;
}
async function readPdf(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes, verbosity: 0, fontExtraProperties: true }).promise;
  const r = await readPdfDocument(doc as never, pdfjs.OPS as never);
  return { ...extractFromBlocks(r.blocks), scanned: r.scannedPages };
}
const brief = (qs: { text: string; options: string[]; answer: number[] }[]) => qs.map((q) => [q.text, q.options, q.answer.map((a) => "ABCDEF"[a]).join("")]);

type Put = (x: number, y: number, t: string, o?: { bold?: boolean; colour?: boolean }) => void;
async function pdf(...pages: ((put: Put) => void)[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const draw of pages) {
    const page = doc.addPage([595, 842]);
    draw((x, y, t, o) => page.drawText(t, { x, y: 842 - y, size: 11, font: o?.bold ? bold : font, color: o?.colour ? rgb(0, 0.6, 0.2) : rgb(0, 0, 0) }));
  }
  return doc.save();
}

describe("answer on the right side", () => {
  it("PDF, with a wrapped question", async () => {
    const bytes = await pdf((put) => {
      put(50, 60, "The Ayushman Bharat aims to target about .................... beneficiaries under");
      put(50, 75, "the scheme?");
      put(530, 60, "B");
      AB.forEach((o, i) => (put(50, 90 + i * 15, "ABCD"[i]), put(75, 90 + i * 15, o)));
      put(50, 160, "Which city is the capital of India?");
      put(530, 160, "D");
      CITY.forEach((o, i) => put(50, 175 + i * 15, `${"ABCD"[i]} ${o}`));
      put(50, 245, "Oranges are a rich source of vitamin C");
      put(530, 245, "A");
      ["True", "False", "Partly", "Unknown"].forEach((o, i) => put(50, 260 + i * 15, `${"ABCD"[i]} ${o}`));
    });
    expect(brief((await readPdf(bytes)).questions)).toEqual(WANT);
  });

  it("PDF with course notes first, and answer letters set between two option rows", async () => {
    const table: [string, string[], string[], string][] = [
      ["Which of these are goals of the plan?", ["1. Clean water", "2. Safe roads"], ["1 only", "2 only", "Both 1 and 2", "None"], "C"],
      ["Who runs the village council?", [], ["The mayor", "The headperson", "The clerk", "The judge"], "B"],
      ["........ is the capital of India.", [], CITY, "D"],
      ["Which colour is the sky?", [], ["Blue", "Red", "Green", "Pink"], "A"],
      ["Read the statements and choose:", ["a) Water is wet.", "b) Fire is cold."], ["Only (a) is true", "Only (b) is true", "Both are true", "Both are false"], "A"],
      ["How many days are in a week?", [], ["Five", "Six", "Seven", "Eight"], "C"],
    ];
    const bytes = await pdf(
      (put) => {
        const notes = ["Village councils", "The council looks after water and roads.", "It has three levels:", "1. Village level", "2. Block level", "3. District level", "Main duties are as follows:", "• Keep the roads safe", "• Keep the water clean", "• Hold a meeting each month", "2. Three-tier system: the levels work together.", "The plan began in 1992 and still runs today."];
        notes.forEach((t, i) => put(72, 60 + i * 16, t));
      },
      (put) => {
        put(60, 50, "Sl. No.");
        put(120, 50, "Questions and Options");
        put(480, 50, "Correct Option");
        let y = 75;
        table.forEach(([q, list, opts, a], n) => {
          put(72, y, String(n + 1));
          put(101, y, q);
          for (const l of list) put(101, (y += 14), l);
          const top = y;
          // Label and text sit at slightly different heights, as in files saved from Word tables.
          opts.forEach((o, i) => (put(101, (y += 16) - 2.5, "ABCD"[i]), put(120, y + 2.2, o)));
          put(498, top + 24.5, a);
          y += 26;
        });
      },
    );
    const { questions } = await readPdf(bytes);
    expect(brief(questions)).toEqual(table.map(([q, list, opts, a]) => [[q, ...list].join("\n"), opts, a]));
    expect(questions.flatMap((q) => q.flags)).toEqual([]);
  });

  it("Word, with tabs and with a table", async () => {
    const paras = WANT.flatMap(([q, opts, a]) => [new Paragraph({ children: [new TextRun(`${q}\t\t${a}`)] }), ...(opts as string[]).map((o, i) => new Paragraph(`${"ABCD"[i]} ${o}`))]);
    const one = await Packer.toBuffer(new Document({ sections: [{ children: paras }] }));
    expect(brief(await read(new Uint8Array(one), "a.docx"))).toEqual(WANT);

    const row = (...c: string[]) => new TableRow({ children: c.map((t) => new TableCell({ children: [new Paragraph(t)] })) });
    const rows = WANT.flatMap(([q, opts, a]) => [row(q as string, a as string), ...(opts as string[]).map((o, i) => row(`${"ABCD"[i]} ${o}`, ""))]);
    const two = await Packer.toBuffer(new Document({ sections: [{ children: [new Table({ rows })] }] }));
    expect(brief(await read(new Uint8Array(two), "b.docx"))).toEqual(WANT);
  });

  it("Excel, with labels inside or beside the text", async () => {
    const sheet = (rows: string[][]) => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "S");
      return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    };
    expect(brief(await read(sheet(WANT.flatMap(([q, o, a]) => [[q as string, a as string], ...(o as string[]).map((t, i) => [`${"ABCD"[i]} ${t}`])])), "a.xlsx"))).toEqual(WANT);
    expect(brief(await read(sheet(WANT.flatMap(([q, o, a]) => [[q as string, "", a as string], ...(o as string[]).map((t, i) => ["ABCD"[i], t])])), "b.xlsx"))).toEqual(WANT);
  });
});

describe("PDF", () => {
  it("two columns, headers and footers, key at the end", async () => {
    const q = (put: Put, x: number, y: number, n: number) => {
      put(x, y, `${n}. Question number ${n} asks what?`);
      ["one", "two", "three", "four"].forEach((o, i) => put(x, y + 14 + i * 14, `(${"abcd"[i]}) ${o} ${n}`));
    };
    const page = (first: number, pageNo: number) => (put: Put) => {
      put(230, 30, "General Knowledge Paper");
      put(290, 820, `${pageNo}`);
      for (let k = 0; k < 4; k++) q(put, 50, 70 + k * 80, first + k);
      for (let k = 0; k < 4; k++) q(put, 320, 70 + k * 80, first + 4 + k);
    };
    const bytes = await pdf(page(1, 1), page(9, 2), (put) => {
      put(230, 30, "General Knowledge Paper");
      put(50, 70, "Answer Key");
      put(50, 90, "1-a 2-b 3-c 4-d 5-a 6-b 7-c 8-d");
      put(50, 105, "9-a 10-b 11-c 12-d 13-a 14-b 15-c 16-d");
    });
    const { questions } = await readPdf(bytes);
    expect(questions.map((x) => x.num)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(questions.map((x) => x.answer[0])).toEqual(Array.from({ length: 16 }, (_, i) => i % 4));
    expect(questions[7].options).toEqual(["one 8", "two 8", "three 8", "four 8"]);
  });
  it("options side by side are not page columns", async () => {
    const { questions } = await readPdf(
      await pdf((put) => {
        for (let n = 0; n < 6; n++) {
          put(50, 60 + n * 60, `${n + 1}. Short one ${n}?`);
          put(60, 75 + n * 60, `(a) p${n}`);
          put(320, 75 + n * 60, `(b) q${n}`);
          put(60, 90 + n * 60, `(c) r${n}`);
          put(320, 90 + n * 60, `(d) s${n}`);
          put(50, 105 + n * 60, "Ans: (c)");
        }
      }),
    );
    expect(questions).toHaveLength(6);
    expect(questions[3].options).toEqual(["p3", "q3", "r3", "s3"]);
    expect(questions.every((x) => x.answer[0] === 2)).toBe(true);
  });
  it("answer shown in bold or in colour", async () => {
    for (const how of [{ bold: true }, { colour: true }]) {
      const { questions } = await readPdf(
        await pdf((put) => {
          for (let n = 0; n < 4; n++) {
            put(50, 60 + n * 80, `${n + 1}. What is item ${n}?`);
            ["one", "two", "three", "four"].forEach((o, i) => put(50, 75 + n * 80 + i * 14, `${"ABCD"[i]}. ${o}`, i === n ? how : undefined));
          }
        }),
      );
      expect(questions.map((x) => x.answer), JSON.stringify(how)).toEqual([[0], [1], [2], [3]]);
      expect(questions[0].flags).toEqual([]);
    }
  });
  it("reports pages without text", async () => {
    expect((await readPdf(await pdf(() => {}))).scanned).toEqual([1]);
  });
});

describe("answers marked by looks", () => {
  const cell = (...runs: TextRun[]) => new TableCell({ children: [new Paragraph({ children: runs })] });
  const word = async (children: (Paragraph | Table)[]) => brief(await read(new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] }))), "a.docx"));
  const grid = (mark: (text: string) => TextRun) => {
    const row = (...c: TextRun[]) => new TableRow({ children: c.map((r) => cell(r)) });
    const t = (text: string) => new TextRun(text);
    return new Table({
      rows: [
        new TableRow({ children: [cell(new TextRun({ text: "1.", bold: true })), cell(new TextRun({ text: "The ", bold: true }), new TextRun({ text: "\t", underline: {} }), new TextRun({ text: "package holds the collection classes.", bold: true }))] }),
        row(t(""), t("A)"), t("java.net"), t("B)"), mark("java.util")),
        row(t(""), t("C)"), t("java.org"), t("D)"), t("java.com")),
        new TableRow({ children: [cell(t("2.")), cell(new TextRun({ text: "Which city is the capital of India?", bold: true }))] }),
        row(t(""), t("A)"), t("Mumbai"), t("B)"), t("Kolkata")),
        row(t(""), t("C)"), t("Chennai"), t("D)"), mark("New Delhi")),
      ],
    });
  };
  const want = [
    ["The ________ package holds the collection classes.", ["java.net", "java.util", "java.org", "java.com"], "B"],
    ["Which city is the capital of India?", CITY, "D"],
  ];
  it("bold, highlighted, coloured or shaded options in a Word table, and underlined blanks", async () => {
    expect(await word([grid((text) => new TextRun({ text, bold: true }))])).toEqual(want);
    expect(await word([grid((text) => new TextRun({ text, highlight: "yellow" }))])).toEqual(want);
    expect(await word([grid((text) => new TextRun({ text, color: "FF0000" }))])).toEqual(want);
    expect(await word([grid((text) => new TextRun({ text, shading: { fill: "FFFF00" } }))])).toEqual(want);
  });
  it("every option in bold is not an answer", async () => {
    const paras = ["1. Which one?", "A) one", "B) two"].map((text) => new Paragraph({ children: [new TextRun({ text, bold: true })] }));
    expect(await word(paras)).toEqual([["Which one?", ["one", "two"], ""]]);
  });
  it("bulleted labels two to a line, with leftover ** marks", async () => {
    const row = (...c: string[]) => new TableRow({ children: c.map((x) => cell(new TextRun(x))) });
    const rows = [["1. What is data?"], ["   - A) Facts used to learn", "   - B) Raw parts"], ["   - C) A result", "D) A language"], ["-"], ["   **Correct Answer:** D"], ["2. **Who learns?**"], ["- A) The model", "- B) The desk"], ["- **Correct Option:** A"]];
    expect(await word([new Table({ rows: rows.map((r) => row(...r)) })])).toEqual([
      ["What is data?", ["Facts used to learn", "Raw parts", "A result", "A language"], "D"],
      ["Who learns?", ["The model", "The desk"], "A"],
    ]);
  });
  it("Excel cells filled with a colour", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Question", "A", "B", "C", "D"], ["Capital of India?", ...CITY], ["Largest city?", ...CITY]]), "S");
    const zip = await JSZip.loadAsync(XLSX.write(book, { type: "array", bookType: "xlsx" }));
    const styles = await zip.file("xl/styles.xml")!.async("string");
    zip.file("xl/styles.xml", styles.replace(/<fills[\s\S]*?<\/fills>/, '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills>').replace(/<cellXfs[\s\S]*?<\/cellXfs>/, '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/></cellXfs>'));
    const path = "xl/worksheets/sheet1.xml";
    zip.file(path, (await zip.file(path)!.async("string")).replace('r="E2"', 'r="E2" s="1"').replace('r="B3"', 'r="B3" s="1"'));
    expect(brief(await read(await zip.generateAsync({ type: "uint8array" }), "a.xlsx"))).toEqual([["Capital of India?", CITY, "D"], ["Largest city?", CITY, "A"]]);
  });
});

describe("tables", () => {
  const csv = (t: string) => read(new TextEncoder().encode(t), "a.csv");
  it("with a header", async () => {
    expect(brief(await csv('S.No,Question,Option A,Option B,Option C,Option D,Correct Answer,Explanation\n1,"Capital, India?",Mumbai,Delhi,Goa,Pune,B,It is\n2,2+2?,3,4,5,6,4,')).slice(0, 2)).toEqual([
      ["Capital, India?", ["Mumbai", "Delhi", "Goa", "Pune"], "B"],
      ["2+2?", ["3", "4", "5", "6"], "B"],
    ]);
  });
  it("without a header, answers as letters or as text", async () => {
    expect(brief(await csv("Capital of India?,Mumbai,Delhi,Goa,Pune,B\nCapital of France?,Paris,Rome,Oslo,Bern,A")).map((x) => x[2])).toEqual(["B", "A"]);
    expect(brief(await csv("1,Capital of India?,Mumbai,Delhi,Goa,Pune,Delhi\n2,Capital of France?,Paris,Rome,Oslo,Bern,Paris")).map((x) => x[2])).toEqual(["B", "A"]);
  });
  it("a whole question in one cell, with its number and answer beside it", async () => {
    const rows = [
      ["No", "Question", "Answer"],
      ["1", "Which are goals?\n1. Clean water\n2. Safe roads\nA. 1 only\nB. 2 only\nC. Both", "C"],
      ["2", "Which city is the capital of India?\nA. Mumbai\nB. Kolkata\nC. Chennai\nD. New Delhi", "D"],
    ];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "S");
    expect(brief(await read(new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" })), "a.xlsx"))).toEqual([
      ["Which are goals?\n1. Clean water\n2. Safe roads", ["1 only", "2 only", "Both"], "C"],
      ["Which city is the capital of India?", CITY, "D"],
    ]);
  });
  it("all options in one cell, or a whole question in one cell", async () => {
    expect(brief(await csv('Question,Options,Answer\nPick?,"A) one\nB) two\nC) three",C'))).toEqual([["Pick?", ["one", "two", "three"], "C"]]);
    expect(brief(await csv('"1. Pick?\nA) one\nB) two\nAns: B"\n"2. Take?\nA) x\nB) y\nAns: A"')).map((x) => x[2])).toEqual(["B", "A"]);
  });
});

describe("other formats", () => {
  it("Word with automatic numbering, bold answers and an answer table", async () => {
    const html = "<ol><li>First thing?<ol><li>aa</li><li><strong>bb</strong></li><li>cc</li></ol></li><li>Second thing?<ol><li><strong>dd</strong></li><li>ee</li><li>ff</li></ol></li></ol>";
    expect(brief(await read(new TextEncoder().encode(`<html><body>${html}</body></html>`), "a.html"))).toEqual([
      ["First thing?", ["aa", "bb", "cc"], "B"],
      ["Second thing?", ["dd", "ee", "ff"], "A"],
    ]);
    const flat = "<p>First thing?</p><ol><li>aa</li><li>bb</li><li>cc</li></ol><p>Ans: b</p><p>Second thing?</p><ol><li>dd</li><li>ee</li><li>ff</li></ol><p>Ans: c</p>";
    expect(brief(await read(new TextEncoder().encode(`<html><body>${flat}</body></html>`), "a.html")).map((x) => x[2])).toEqual(["B", "C"]);
    const key = "<p>1. First?</p><p>A) aa</p><p>B) bb</p><p>2. Second?</p><p>A) cc</p><p>B) dd</p><p>Answer key</p><table><tr><td>1</td><td>B</td></tr><tr><td>2</td><td>A</td></tr></table>";
    expect(brief(await read(new TextEncoder().encode(`<html><body>${key}</body></html>`), "a.html")).map((x) => x[2])).toEqual(["B", "A"]);
  });
  it("PowerPoint, RTF and JSON", async () => {
    const zip = new JSZip();
    const p = (t: string) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`;
    zip.file("ppt/slides/slide1.xml", `<?xml version="1.0"?><x xmlns:a="a">${["1. Pick?", "A) one", "B) two", "Ans: B"].map(p).join("")}</x>`);
    expect(brief(await read(await zip.generateAsync({ type: "uint8array" }), "a.pptx"))).toEqual([["Pick?", ["one", "two"], "B"]]);
    expect(brief(await read(new TextEncoder().encode("{\\rtf1{\\fonttbl{\\f0 Arial;}}\\f0 1. Pick?\\par A) one\\par B) tw\\'6f\\par Ans: B\\par}"), "a.rtf"))).toEqual([["Pick?", ["one", "two"], "B"]]);
    expect(brief(await read(new TextEncoder().encode(JSON.stringify({ quiz: [{ question: "Pick?", options: ["one", "two"], correctIndex: 1 }] })), "a.json"))).toEqual([["Pick?", ["one", "two"], "B"]]);
  });
  it("explains files it cannot read", () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]);
    expect(() => sniff(ole, "old.doc")).toThrow(/old \.doc/);
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0]), "photo")).toBe("image");
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), "photo.txt")).toBe("image");
    expect(() => sniff(ole, "locked.docx")).toThrow(/password/);
  });
});
