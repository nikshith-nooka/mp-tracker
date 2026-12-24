/** One Rajya Sabha question as written by packages/ingest (data/parliament/questions/<date>.json). */
export type QuestionRecord = {
  id: string;
  house: "RS";
  session: number;
  date: string;
  kind: "starred" | "unstarred";
  answer_type: "oral" | "written";
  number: string;
  /**
   * Issue #16: the ministry printed on the answer sheet where its "MINISTRY OF"
   * header and "Will the Minister of" line agree; otherwise `ministry_index`.
   */
  ministry: string;
  /** The Debates index's ministry, as listed there. */
  ministry_index?: string;
  subject: string;
  members: string[];
  /**
   * Issue #12: per `members` entry, the Rajya Sabha member numbers (mpsno) its
   * spelling maps to in data/parliament/member-aliases.json; [] if unmatched.
   * For grouping and search only; `members` is what the Report prints.
   */
  member_ids?: number[][];
  answered_by?: string | null;
  question_text: string;
  answer_text: string;
  source: {
    pdf_url: string;
    pdf_sha256: string;
    vol_or_session: number;
    no: number;
    pages: [number, number];
    report_date: string;
    item_pdf_url?: string;
    /** Issue #20: the Debates index's page range, where the text was taken from other (verified) pages. */
    pages_index?: [number, number];
  };
  credit: string;
  has_unreliable_text?: boolean;
  unreliable_reasons?: string[];
  /** Issue #20: the text is (also) another question's answer sheet. */
  has_misaligned_text?: boolean;
  has_ocr_text?: boolean;
  has_unextracted_page?: boolean;
  has_unextracted_table?: boolean;
  split_failed?: boolean;
  members_from_index?: boolean;
  members_unmatched?: boolean;
  /** Issue #4: AI summaries by language, added by scripts/build-data.ts from data/parliament/summaries.json. */
  summary?: Partial<Record<"en" | "hi" | "te", string>>;
};

/**
 * How far the extracted text can be shown, from the record's own flags only:
 * - withheld: garbled (Hindi, glyph codes), OCR, or another question's sheet
 *   (misaligned); show the PDF, never the text.
 * - unverified: tables or empty pages; show the PDF first, the text only behind
 *   a label saying it is unverified.
 * - verified: no flag raised; the text is shown as the record holds it.
 */
export type TextStatus = "verified" | "unverified" | "withheld";

export function textStatus(r: Partial<QuestionRecord>): TextStatus {
  if (r.has_unreliable_text || r.has_ocr_text || r.has_misaligned_text)
    return "withheld";
  if (r.has_unextracted_page || r.has_unextracted_table) return "unverified";
  return "verified";
}

export type KindCode = "oral" | "starred" | "unstarred";

export function kindCode(
  r: Pick<QuestionRecord, "kind" | "answer_type">,
): KindCode {
  return r.answer_type === "oral" ? "oral" : r.kind;
}

export const KIND_LABEL: Record<KindCode, string> = {
  oral: "Starred, answered orally",
  starred: "Starred, written answer",
  unstarred: "Unstarred, written answer",
};

/** Words for the search index and for queries: the same rule on both sides. */
export function tokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const HONORIFIC = /^(shri|sh|smt|dr|ms|mrs|mr|kumari|km|sushri|prof)\b\.?\s*/;

/**
 * Some `members` entries are not names: extraction picked up question text
 * ("a) The number of ..."), stray marks ("(OIH)", "\\") or two members on one
 * line ("SMT. X SHRI Y"). They stay on the question page as printed, but get
 * no member page.
 */
export function looksLikeName(name: string): boolean {
  return (
    !/[(),\\/\d]/.test(name) &&
    !/^[a-z]/.test(name) &&
    name.trim().split(/\s+/).length <= 7 &&
    !/\S\s+(shri|smt|dr)\b/i.test(name)
  );
}

/** "Shri. R. Dharmar" -> "r-dharmar": the name without its honorific, for URLs. */
export function memberSlug(name: string): string {
  let s = name.toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();
  for (let prev = ""; prev !== s;) {
    prev = s;
    s = s.replace(HONORIFIC, "");
  }
  return slugify(s);
}

/**
 * The index and the printed pages spell a member's name several ways
 * ("SHRI R. DHARMAR", "Shri. R. Dharmar", "R. DHARMAR", "R.DHARMAR"); one key
 * joins them: no honorific, letters only.
 * ponytail: name-based, so two different members with the same name would
 * share a page; a member id from the source would fix it, none is published.
 */
export function memberKey(name: string): string {
  return memberSlug(name).replace(/-/g, "");
}
