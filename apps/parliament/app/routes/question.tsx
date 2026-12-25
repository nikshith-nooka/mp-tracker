import { data, Link } from "react-router";
import { longDate } from "../lib/format";
import { byId, ix, loadRecord } from "../lib/index.server";
import {
  KIND_LABEL,
  kindCode,
  looksLikeName,
  memberKey,
  textStatus,
} from "../lib/record";
import type { QuestionRecord } from "../lib/record";
import { printedNumber, Shell } from "../shell";
import type { Route } from "./+types/question";

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const record = await loadRecord(
    context.cloudflare.env.ASSETS,
    request.url,
    params.id,
  );
  if (!record) throw data(null, { status: 404 });
  const q = byId.get(record.id)!;
  // Member pages for the names that have one (same key as the index).
  const pages = new Map(q.members.map((m) => [memberKey(m.name), m.slug]));
  const members = record.members.map((name) => ({
    name,
    slug: looksLikeName(name) ? pages.get(memberKey(name)) : undefined,
  }));
  return { record, members, ministry: q.ministry, session: ix.session };
}

export function meta({ data }: Route.MetaArgs): Route.MetaDescriptors {
  if (!data) return [{ title: "Question not found | MP Tracker" }];
  const r = data.record;
  return [
    { title: `${r.subject} (${longDate(r.date)}) | MP Tracker` },
    {
      name: "description",
      content: `Rajya Sabha ${KIND_LABEL[kindCode(r)].toLowerCase()} question ${r.number}, Ministry of ${r.ministry}, answered on ${longDate(r.date)}.`,
    },
  ];
}

export const CHECK_NOTE =
  "The text of this answer could not be checked against the official page; read it in the official PDF.";

/** Issue #4: the label every AI summary carries, beside the official text. */
const SUMMARY_LABEL = "AI summary, may contain errors, read the official text";

/** Why the record's own flags hold the text back, in plain words. */
function reasons(r: QuestionRecord): string[] {
  return [
    r.has_misaligned_text &&
      "The extracted text is another question's answer sheet: the page range listed for this question does not match the PDF.",
    r.has_unreliable_text &&
      (r.unreliable_reasons ?? ["garbled"]).some((x) => x !== "misaligned") &&
      "The extracted text is garbled (for example Hindi, or characters that came out as codes).",
    r.has_ocr_text &&
      "Some pages are scans; their text is machine-read and has errors.",
    r.has_unextracted_page &&
      "A page had no readable text (an image or a title page).",
    r.has_unextracted_table &&
      "The answer has tables; their rows and columns may not line up as printed.",
  ].filter((x): x is string => Boolean(x));
}

function Verbatim({ r }: { r: QuestionRecord }) {
  return (
    <>
      {r.split_failed && (
        <p className="aside">
          The question and the answer could not be told apart in the text, so
          all of it is under “Answer”.
        </p>
      )}
      {r.question_text && (
        <section aria-labelledby="question-h">
          <h2 id="question-h">Question</h2>
          <pre className="verbatim" data-testid="question-text">
            {r.question_text}
          </pre>
        </section>
      )}
      <section aria-labelledby="answer-h">
        <h2 id="answer-h">Answer</h2>
        <pre
          className={
            r.has_unextracted_table ? "verbatim verbatim--table" : "verbatim"
          }
          data-testid="answer-text"
          // A table scrolls sideways, so it must take keyboard focus.
          {...(r.has_unextracted_table && {
            tabIndex: 0,
            "aria-labelledby": "answer-h",
          })}
        >
          {r.answer_text}
        </pre>
      </section>
    </>
  );
}

export default function Question({ loaderData }: Route.ComponentProps) {
  const { record: r, members, ministry, session } = loaderData;
  const kind = kindCode(r);
  const status = textStatus(r);
  const [from, to] = r.source.pages;
  const summary = Object.entries(r.summary ?? {}).filter(([, v]) => v);
  const pdf = (
    <ul className="sources">
      <li>
        <a href={r.source.pdf_url} rel="noopener">
          Official Report (Part-I) of {longDate(r.source.report_date)}, PDF
        </a>
        : this question is on printed pages {from} to {to}.
      </li>
      {r.source.item_pdf_url && (
        <li>
          <a href={r.source.item_pdf_url} rel="noopener">
            This question alone, PDF
          </a>{" "}
          (from the Rajya Sabha Debates archive).
        </li>
      )}
    </ul>
  );

  return (
    <Shell paper={r.kind === "starred" ? "starred" : undefined}>
      <article className="sheet">
        <header className="sheet__head">
          <p
            className={
              status === "verified"
                ? "sheet__no"
                : "sheet__no sheet__no--hollow"
            }
            aria-hidden="true"
          >
            {printedNumber(kind, r.number)}
          </p>
          <p className="sheet__kind">
            {r.kind === "starred" ? "Starred" : "Unstarred"} question {r.number}
            , {r.answer_type === "oral" ? "answered orally" : "written answer"}.
            Rajya Sabha, session {session}.
          </p>
          <h1 className="sheet__subject">{r.subject}</h1>
        </header>

        <dl className="facts">
          <div>
            <dt>Answered on</dt>
            <dd>
              <time dateTime={r.date}>{longDate(r.date)}</time>
              {r.source.report_date !== r.date && (
                <>
                  {" "}
                  (printed in the Report of {longDate(r.source.report_date)})
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Ministry</dt>
            <dd>
              <Link to={`/ministries/${ministry.slug}`}>{r.ministry}</Link>
            </dd>
          </div>
          <div>
            <dt>Asked by</dt>
            <dd>
              <ul className="names">
                {members.map((m) => (
                  <li key={m.name}>
                    {m.slug ? (
                      <Link to={`/members/${m.slug}`}>{m.name}</Link>
                    ) : (
                      m.name
                    )}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div>
            <dt>Answered by</dt>
            <dd>
              {status !== "withheld" && r.answered_by
                ? r.answered_by
                : "See the official PDF"}
            </dd>
          </div>
        </dl>

        <section className="credit" aria-labelledby="credit-h">
          <h2 id="credit-h" className="sr-only">
            Source
          </h2>
          <p className="credit__line" data-testid="credit">
            {r.credit}
          </p>
          {pdf}
        </section>

        {status !== "verified" && (
          <div className="check" role="note">
            <p className="check__lead">{CHECK_NOTE}</p>
            <ul>
              {reasons(r).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}

        {summary.length > 0 && (
          <section
            className="summary"
            aria-labelledby="summary-h"
            data-testid="ai-summary"
          >
            <h2 id="summary-h">{SUMMARY_LABEL}</h2>
            {summary.map(([lang, text]) => (
              <p key={lang} lang={lang}>
                {text}
              </p>
            ))}
          </section>
        )}

        {status === "verified" && <Verbatim r={r} />}
        {status === "unverified" && (
          <details className="unverified">
            <summary>Show the extracted text (unverified)</summary>
            <p className="aside">
              Unverified: this is the text as extracted from the PDF, not
              checked against the printed page. Quote the official PDF, not
              this.
            </p>
            <Verbatim r={r} />
          </details>
        )}
      </article>
    </Shell>
  );
}
