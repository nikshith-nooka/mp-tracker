import { describe, expect, test } from "vitest";
import type { QuestionRecord } from "./record.ts";
import {
  compose,
  isRejected,
  questionParts,
  type Rejection,
  sourceHash,
  type Summaries,
  summaryFor,
} from "../../scripts/summaries.ts";

const r = {
  id: "RS-1",
  subject: "PARKS",
  ministry: "TEXTILES",
  question_text: "Will parks be set up in Telangana?",
  answer_text: "7 parks are approved; one is in Telangana (Warangal).",
} as QuestionRecord;
const en =
  "Asked: Whether parks will be set up in Telangana.\nAnswered: 7 parks are approved, one in Telangana.\nNot answered: Nothing obvious.";
const store: Summaries = {
  label: "",
  summaries: {
    [r.id]: {
      model: "m",
      prompt_version: "v",
      generated_on: "2026-12-24",
      source_sha256: sourceHash(r),
      usage: { prompt_tokens: 0, completion_tokens: 0, neurons: 0 },
      en,
    },
  },
};
const reject = (hash: string): Rejection[] => [
  { id: r.id, source_sha256: hash, reason: "wrong", reviewed: "2026-12-24" },
];

describe("human-review rejections", () => {
  test("a passing summary is shown when nobody rejected it", () => {
    expect(summaryFor(store, [], r)).toEqual({ en });
  });
  test("a rejection for this source text keeps the summary off the page", () => {
    expect(isRejected(reject(sourceHash(r)), r)).toBe(true);
    expect(summaryFor(store, reject(sourceHash(r)), r)).toBeUndefined();
  });
  test("a rejection of older source text no longer applies", () => {
    expect(isRejected(reject("0".repeat(64)), r)).toBe(false);
    expect(summaryFor(store, reject("0".repeat(64)), r)).toEqual({ en });
  });
  test("a rejection of another record does not apply", () => {
    expect(isRejected(reject(sourceHash(r)), { ...r, id: "RS-2" })).toBe(false);
  });
});

describe("summaryFor re-checks the stored text", () => {
  test("an ungrounded summary in the store is not shown", () => {
    const bad = structuredClone(store);
    bad.summaries[r.id]!.en = en.replace("7 parks", "8 parks");
    expect(summaryFor(bad, [], r)).toBeUndefined();
  });
  test("a summary of changed source text is not shown", () => {
    expect(
      summaryFor(store, [], { ...r, answer_text: "changed" }),
    ).toBeUndefined();
  });
  test("a flagged record gets no summary", () => {
    expect(summaryFor(store, [], { ...r, has_ocr_text: true })).toBeUndefined();
  });
  test("a record holding another question's sheet gets no summary (issue #20)", () => {
    expect(
      summaryFor(store, [], { ...r, has_misaligned_text: true }),
    ).toBeUndefined();
  });
});

describe("question parts", () => {
  test("letters are split in order, even run into the text or doubled", () => {
    expect(
      questionParts(
        "Will the Minister of X be pleased to state:\n(a) whether A;\n(b)b) if so, B; (c)the C; and\n(d) D?",
      ),
    ).toEqual(["whether A;", "if so, B;", "the C; and", "D?"]);
  });
  test("a repeated letter stays in its part; no letters is one part", () => {
    expect(questionParts("be pleased to state: a) A (b) B (b) C")).toEqual([
      "A",
      "B (b) C",
    ]);
    expect(questionParts("be pleased to state: whether A?")).toEqual([
      "whether A?",
    ]);
  });
});

describe("compose builds 'Not answered' from the per-part verdicts", () => {
  const head = "Asked: A.\nAnswered: B.";
  const parts = [
    "whether the scheme is working in the state",
    "if so, details",
  ];
  test("all answered, or not arising, is Nothing obvious", () => {
    expect(compose(`${head}\n(a) answered\n(b) does not arise`, parts)).toBe(
      `${head}\nNot answered: Nothing obvious.`,
    );
  });
  test("missing and partly parts are listed, with the part's words if no reason", () => {
    expect(
      compose(`${head}\n(a) partly\n(b) missing: the funds allocated.`, parts),
    ).toBe(
      `${head}\nNot answered: (a) only partly: whether the scheme is working in the state…; (b) the funds allocated.`,
    );
  });
  test("a reply without one verdict per part, in order, is refused", () => {
    expect(compose(`${head}\n(a) answered`, parts)).toBeUndefined();
    expect(
      compose(`${head}\n(b) answered\n(a) answered`, parts),
    ).toBeUndefined();
    expect(compose(`(a) answered\n(b) answered`, parts)).toBeUndefined();
  });
});
