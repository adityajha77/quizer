import type { Line } from "./lines";

/**
 * Many fonts draw "fi", "fl", "ff" and "Th" as one joined shape. Some PDFs never say which letters that shape
 * stands for, so reading or copying the file gives "data ow" for "data flow". This puts the letters back.
 */
const JOINED = ["ffi", "ffl", "fi", "fl", "ff", "Th"];

// A star stands for the usual endings.
const WORDS = `
flow* workflow* overflow* underflow* inflow* outflow* airflow* flowchart* dataflow* flexible flexibly flexibility inflexible reflex* reflect* reflection* reflective inflect* deflect* deflection*
conflict* influence* influential influenza inflation inflationary deflation inflate* flood* floor* fluid* fluorine fluoride* fluorescent fluorescence fluctuate* fluctuation* flight* flower* flora flame* flammable flagship fluent* fluency fluency affluent effluent* influx reflux flutter flip* flipped
first firstly field* subfield* figure* final* finalize* finalist* finance* financial* financing finite infinite* infinity finding* finger* fingerprint* fiction fifth fifteen fifty fight* filter* filtering filtration fiber* fibre* fibrous fission fiscal fishery fisheries fixation firewall* firmware file* filename* profile* film*
define* defining redefine* undefined definition* definite* indefinite* refine* refinement* confine* confinement deficit* deficiency deficiencies deficient benefit* benefited beneficial beneficiary beneficiaries specific* specifically specification* specified specifies specifier* unspecified
identified identifies identifier* identification unidentified modified modifies modifier* modification* classified classifies classification* unclassified notified notifies notification* verified verifies verifier* verification* certified certifies certificate* certification* qualified qualifies qualification* qualifier* unqualified
justified justifies justification* clarified clarifies clarification* simplified simplifies simplification* amplified amplifies amplifier* amplification unified unifies unification satisfied satisfies unsatisfied quantified quantifies quantifier* quantification diversified diversification intensified intensification rectified rectifier* rectification purified purification solidified solidification magnified magnification ratified ratification fortified fortification stratified stratification gasification electrified electrification falsified falsification personification codified codification
significant* significance insignificant scientific* scientifically artificial* superficial* pacific sacrifice* prefix* suffix* infix postfix affix* configure* configuration* reconfigure* confirm* confirmation* confide* confidence confident* confidential* confidentiality fulfil fulfill* profit* profitable profitability nonprofit traffic trafficking graffiti
office* officer* official* officially efficient* efficiency efficiencies inefficient* inefficiency coefficient* sufficient* insufficient* sufficiency difficult* difficulty difficulties
affect* affected effect* effective* effectiveness ineffective effector* effort* effortless offer* offering* offence* offense* offensive offline offset* offspring offshore differ* different* difference* differential* differentiate* differentiation differentiable indifferent indifference diffuse* diffusion diffract* diffraction suffer* buffer* buffering buffered affair* afford* affordable affordability affinity affiliate* affiliation affirm* affirmative affluence staff* staffing stiffness coffee tariff* sheriff* shuffle* shuffling scaffold* scaffolding
the this that then these there they their them than those though through thus three third thirty theory theories theorem* thermal thermodynamics therefore thing* think* threshold* throughput thread*
`;
/** Without the joined letters these still look like something else, so they need proof that the text has the problem. */
const UNSURE = new Set("ow ows le les led lename lenames lm lms eld elds ne nd nal rst rmware ber bers bre bres prole proles dene dened denes rene rened renes conne conned connes classier sta stas gure gures nite ght ghts prot prots oor oors ame ames ora ora ip ips ipped nish e is at en ese ere ey eir em an ose ough rough us ree ird irty eory eories eorem eorems ermal erefore ing ings ink inks inking reshold resholds read reads oer oers dier diers eect eects aect aects oce oces co ee cer".split(" "));

/** Real words that a lost "fi" or "fl" could also leave behind. They are never touched. Found by running a full English word list through this file. */
const REAL = new Set("ameer ameers arm armed armer armers arming arms ax axed axes bred breed breer breers brer brers bring conder conders elder elders elding full led leed leer leers ling naled owed ower owing owly species stang stay taring tracking utter".split(" "));
/** A lone "ow" or "le" proves nothing, but these pairs do. */
const PAIR = /\b(?:data|control|cash|blood|air|heat|current|fluid|water|traffic|information|power|work) ows?\b/i;
const PAIR_LE = /\b(?:text|data|source|log|header|output|input|a|the) les?\b(?! [A-Z])/;

const FORMS = new Set<string>();
for (const w of WORDS.split(/\s+/)) {
  if (!w) continue;
  const base = w.replace("*", "");
  FORMS.add(base);
  if (base === w) continue;
  for (const end of ["s", "ed", "ing", "er", "ers", "ly"]) FORMS.add(base + end);
  if (base.endsWith("e")) for (const end of ["d", "r", "rs"]) FORMS.add(base + end);
  if (base.endsWith("e")) FORMS.add(`${base.slice(0, -1)}ing`);
  if (base.endsWith("x")) FORMS.add(`${base}es`);
}

/** What a word looks like once its joined letters are gone, and the one word it can be. */
const BROKEN = new Map<string, { at: number; put: string } | null>();
for (const w of FORMS)
  for (const j of JOINED) {
    const low = j.toLowerCase();
    if (j === "Th" && !w.startsWith("th")) continue;
    for (let at = w.indexOf(low); at >= 0; at = j === "Th" ? -1 : w.indexOf(low, at + 1)) {
      // "ffi" is joined as a whole, never as "ff" beside "i".
      if (low === "ff" && /[il]/.test(w[at + 2] ?? "")) continue;
      if ((low === "fi" || low === "fl") && w[at - 1] === "f") continue;
      const left = w.slice(0, at) + w.slice(at + low.length);
      const old = BROKEN.get(left);
      if (!left || FORMS.has(left) || REAL.has(left)) continue;
      BROKEN.set(left, old === undefined || (old && old.at === at && old.put === j) ? { at, put: j } : null);
    }
  }

/** A character the PDF could not name. Each distinct shape gets its own mark from this private range. */
export const MARK = /[\uE100-\uE1FF]/;
export const UNREADABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/;
export const markFor = (shapes: Map<string, string>, shape: string) => {
  if (!shapes.has(shape)) shapes.set(shape, String.fromCharCode(0xe100 + Math.min(shapes.size, 255)));
  return shapes.get(shape)!;
};

const WORD = /[A-Za-z\uE100-\uE1FF]+/g;

/** The same shape always stands for the same letters, so every word it appears in helps to name it. */
export function mendMarks(lines: Line[]): Line[] {
  const votes = new Map<string, Map<string, number>>();
  for (const l of lines)
    for (const [word] of l.text.matchAll(WORD)) {
      const marks = [...word].filter((c) => MARK.test(c));
      if (marks.length !== 1 || word.length < 2) continue;
      for (const j of JOINED) {
        if (!FORMS.has(word.replace(marks[0], j).toLowerCase()) || (j === "Th" && !word.startsWith(marks[0]))) continue;
        const v = votes.get(marks[0]) ?? new Map<string, number>();
        votes.set(marks[0], v.set(j, (v.get(j) ?? 0) + 1));
      }
    }
  const name = new Map<string, string>();
  for (const [mark, v] of votes) {
    const [best, second] = [...v].sort((a, b) => b[1] - a[1]);
    if (!second || best[1] > second[1]) name.set(mark, best[0]);
  }
  return lines.map((l) => {
    if (!MARK.test(l.text)) return l;
    let text = "";
    const em: boolean[] = [];
    [...l.text].forEach((c, i, all) => {
      const beside = /[A-Za-z]/.test(all[i - 1] ?? "") || /[A-Za-z]/.test(all[i + 1] ?? "");
      // Not part of a word: a bullet or an ornament. In a word but unknown: show that something is missing.
      const put = MARK.test(c) ? (name.get(c) ?? (beside ? "\uFFFD" : " ")) : c;
      text += put;
      for (let k = 0; k < put.length; k++) em.push(l.em[i]);
    });
    return { text, em };
  });
}

/** For text where the joined letters are simply gone, as when it was copied out of such a PDF. */
export function mendWords(texts: string[]): string[] {
  const find = (word: string) => {
    const fix = BROKEN.get(word.toLowerCase());
    return fix && (fix.put !== "Th" || /^[a-z]/.test(word)) ? fix : null;
  };
  const sure = texts.some((t) => PAIR.test(t) || PAIR_LE.test(t) || [...t.matchAll(/[A-Za-z]+/g)].some(([w]) => !UNSURE.has(w.toLowerCase()) && !/^Benets?$/.test(w) && find(w)?.put.startsWith("f")));
  if (!sure) return texts;
  return texts.map((t) =>
    t.replace(/[A-Za-z]+/g, (word, at: number) => {
      const fix = find(word);
      if (!fix) return word;
      if (UNSURE.has(word.toLowerCase())) {
        // "e degree of…" can only be "The" at the start, before another word.
        if (fix.put === "Th" && (at > 0 || !/^\s[a-z]{2,}|^\s[A-Z][a-z]+/.test(t.slice(word.length)) || /^\s(?:is|to|and|or|power|equals)\b/.test(t.slice(word.length)))) return word;
      } else if (fix.put === "Th" && at > 0) return word;
      return word.slice(0, fix.at) + fix.put + word.slice(fix.at);
    }),
  );
}

/** Some PDFs break lines in the middle of a word: "implementatio" / "n of another". Rejoin when the whole word is used elsewhere. */
export function mendBreaks(lines: Line[], full: (i: number) => boolean): Line[] {
  const seen = new Set<string>(["or", "of", "to", "in", "is", "on", "an", "as", "at", "by", "it", "be", "the", "and", "for", "are", "with", "that", "this", "from", "which", "user", "another", "when", "what"]);
  for (const l of lines) for (const [w] of l.text.slice(0).matchAll(/(?<=[^A-Za-z]|^)[A-Za-z]+(?=[^A-Za-z])/g)) seen.add(w.toLowerCase());
  const out = lines.map((l) => ({ ...l }));
  for (let i = 0; i + 1 < out.length; i++) {
    if (!full(i)) continue;
    const a = /[A-Za-z]+$/.exec(out[i].text)?.[0];
    const b = /^[a-z]+/.exec(out[i + 1].text)?.[0];
    if (!a || !b || !seen.has((a + b).toLowerCase())) continue;
    // Both halves are words of their own: a normal line break.
    const edge = (w: string) => w.length > 1 && lines.some((l, k) => [...l.text.matchAll(/[A-Za-z]+/g)].some((m) => m[0].toLowerCase() === w.toLowerCase() && !(k === i && m.index + w.length === l.text.length) && !(k === i + 1 && m.index === 0)));
    if (/^(?:a|i)$/i.test(a) ? b.length > 1 && edge(b) : edge(a) && edge(b)) continue;
    const take = /^\S+\s?/.exec(out[i + 1].text)![0].length;
    const next = out[i + 1];
    out[i] = { text: out[i].text + next.text.slice(0, take).trimEnd(), em: [...out[i].em, ...next.em.slice(0, next.text.slice(0, take).trimEnd().length)] };
    out[i + 1] = { text: next.text.slice(take), em: next.em.slice(take) };
  }
  return out;
}
