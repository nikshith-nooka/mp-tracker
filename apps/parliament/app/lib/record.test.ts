import { describe, expect, test } from "vitest";
import {
  kindCode,
  looksLikeName,
  memberKey,
  memberSlug,
  textStatus,
  tokens,
} from "./record.ts";

describe("textStatus: only the record's own flags decide", () => {
  test("no flags: verified", () => {
    expect(textStatus({})).toBe("verified");
    expect(textStatus({ has_unreliable_text: false, split_failed: true })).toBe(
      "verified",
    );
  });
  test("garbled or OCR text is withheld", () => {
    expect(textStatus({ has_unreliable_text: true })).toBe("withheld");
    expect(textStatus({ has_ocr_text: true })).toBe("withheld");
    expect(
      textStatus({ has_unreliable_text: true, has_unextracted_table: true }),
    ).toBe("withheld");
  });
  test("another question's sheet (issue #20) is withheld", () => {
    expect(textStatus({ has_misaligned_text: true })).toBe("withheld");
    expect(
      textStatus({ has_misaligned_text: true, has_unextracted_table: true }),
    ).toBe("withheld");
  });
  test("tables and empty pages are unverified", () => {
    expect(textStatus({ has_unextracted_table: true })).toBe("unverified");
    expect(textStatus({ has_unextracted_page: true })).toBe("unverified");
  });
});

test("kindCode: oral answers are their own kind", () => {
  expect(kindCode({ kind: "starred", answer_type: "oral" })).toBe("oral");
  expect(kindCode({ kind: "starred", answer_type: "written" })).toBe("starred");
  expect(kindCode({ kind: "unstarred", answer_type: "written" })).toBe(
    "unstarred",
  );
});

test("tokens: lower-case words and numbers", () => {
  expect(tokens("Kavach, ₹55 to 60 — RAILWAY's")).toEqual([
    "kavach",
    "55",
    "to",
    "60",
    "railway",
    "s",
  ]);
});

describe("member names", () => {
  test("spellings of one name share a key", () => {
    const k = memberKey("SHRI R. DHARMAR");
    for (const v of [
      "Shri. R. Dharmar",
      "R. DHARMAR",
      "R. DHARMAR",
      "Shri R.Dharmar",
    ])
      expect(memberKey(v)).toBe(k);
    expect(memberKey("SMT. RANJEET RANJAN")).toBe(
      memberKey("Smt Ranjeet Ranjan"),
    );
    expect(memberKey("SHRI DEREK O’ BRIEN")).toBe(memberKey('DEREK O"BRIEN'));
  });
  test("an honorific inside a name is kept", () => {
    expect(memberKey("Shri Sant Balbir Singh")).toBe("santbalbirsingh");
    expect(memberSlug("DR. DRUPADI DEVI")).toBe("drupadi-devi");
  });
  test("text that is not a name gets no member page", () => {
    expect(looksLikeName("SHRI RAGHAV CHADHA")).toBe(true);
    expect(looksLikeName("SHRI DEREK O’ BRIEN")).toBe(true);
    expect(looksLikeName("(OIH)")).toBe(false);
    expect(looksLikeName("\\")).toBe(false);
    expect(looksLikeName("SMT. JEBI MATHER HISHAM SHRI NEERAJ DANGI")).toBe(
      false,
    );
    expect(looksLikeName("a) The number of foreign companies registered")).toBe(
      false,
    );
    expect(
      looksLikeName(
        "state Will the Minister of Consumer Affairs be pleased to",
      ),
    ).toBe(false);
  });
});
