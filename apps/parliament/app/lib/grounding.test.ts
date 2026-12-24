import { describe, expect, test } from "vitest";
import { checkGrounding, normaliseDigits } from "./grounding.ts";

const SOURCE = `STARRED QUESTION NO. *1 ANSWERED ON 03.02.2025
'NAMAMI GODAVARI' RIVER INITIATIVE
Will the Minister of JAL SHAKTI be pleased to state irrigation needs in the Marathwada region of Maharashtra?
Government of Maharashtra has informed that ultimate irrigation potential of Marathwada region is 19.50
lakh hectare, out of which 16.80 lakh hectare has been created through 1,270 completed and ongoing
projects. Central assistance of Rs. 1,23,456 crore was released under PMKSY, covering 45% of the area.
The Ministry allocated Rs. 480/- crore for INSAT-3DS.`;

const ok = (s: string) =>
  expect(checkGrounding(s, SOURCE)).toEqual({ ok: true });
const missing = (s: string) => {
  const g = checkGrounding(s, SOURCE);
  expect(g.ok).toBe(false);
  return g.ok ? [] : g.missing;
};

describe("normaliseDigits", () => {
  test("commas between digits go, Indic digits become ASCII", () => {
    expect(normaliseDigits("1,23,456 and 1,270")).toBe("123456 and 1270");
    expect(normaliseDigits("१२७० / ౧౨౭౦")).toBe("1270 / 1270");
    expect(normaliseDigits("a, b")).toBe("a, b");
  });
});

describe("checkGrounding passes what the source says", () => {
  test("numbers with or without commas, trailing zeros or leading zeros", () => {
    ok(
      "Asked: irrigation needs in Marathwada, Maharashtra.\nAnswered: 16.8 lakh hectare of 19.50 lakh hectare is created through 1270 projects.\nNot answered: whether a team of experts will be sent.",
    );
    ok(
      "Answered: Rs. 123,456 crore was released under PMKSY, 45% of the area.",
    );
  });
  test("dates as printed, and a month name the source date implies", () => {
    ok("Answered on 03.02.2025.");
    ok("The answer was given on 3 February 2025.");
  });
  test("an ordinary word starting a sentence needs no source", () => {
    ok("Irrigation is a state subject. Funding comes from the states.");
  });
  test("a letter after digits is part of the token, not a name", () => {
    expect(
      checkGrounding("Answered: 2D and 3D seismic data.", "2D and 3D data"),
    ).toEqual({ ok: true });
  });
});

describe("checkGrounding fails what the source does not say", () => {
  test("a number not in the source", () => {
    expect(missing("Answered: 1,271 projects were completed.")).toEqual([
      "1271",
    ]);
  });
  test("a date not in the source", () => {
    expect(missing("Answered on 04.02.2025.")).toContain("04.02.2025");
  });
  test("a month the source never mentions", () => {
    expect(missing("Answered in March 2025.")).toEqual(["March"]);
  });
  test("an amount with the wrong unit", () => {
    expect(missing("Answered: Rs. 1,23,456 lakh was released.")).toEqual([
      "123456 lakh",
    ]);
  });
  test("a named entity or acronym not in the source", () => {
    expect(missing("Answered: the scheme also covers Vidarbha.")).toEqual([
      "Vidarbha",
    ]);
    expect(missing("NITI Aayog reviewed it.")).toEqual(["NITI", "Aayog"]);
  });
  test("part of a decimal is not the decimal", () => {
    expect(missing("Answered: 80 lakh hectare was created.")).toEqual([
      "80",
      "80 lakh",
    ]);
  });
  test("a percentage not in the source", () => {
    expect(missing("It covers 54% of the area.")).toEqual(["54", "54%"]);
  });
});
