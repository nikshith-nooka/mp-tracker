import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { longDate, plural } from "./lib/format";
import { KIND_LABEL, type KindCode } from "./lib/record";
import type { Question } from "./lib/search";

export const REPO = "https://github.com/nikshith-nooka/mp-tracker";
export const COVERAGE =
  "Rajya Sabha, session 267 only (Budget Session, 31 January to 4 April 2025)";

const NAV = [
  ["/search", "Search"],
  ["/members", "Members"],
  ["/ministries", "Ministries"],
  ["/lok-sabha", "Lok Sabha"],
  ["/about", "About the data"],
] as const;

/** Skip link, header and the footer every page carries. */
export function Shell({
  children,
  paper,
}: {
  children: ReactNode;
  /** The sheet the page is printed on: pink for a starred question, the
      other House's green for the Lok Sabha page. White otherwise. */
  paper?: "starred" | "lok-sabha";
}) {
  return (
    <div className={paper ? `paper paper--${paper}` : "paper"}>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header className="masthead">
        <div className="masthead__row">
          <Link to="/" className="wordmark">
            MP Tracker
          </Link>
          <nav aria-label="Sections">
            <ul className="nav">
              {NAV.map(([to, label]) => (
                <li key={to}>
                  <NavLink to={to}>{label}</NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="main">
        {children}
      </main>
      <footer className="footer">
        <p>
          <strong>
            Not an official website of the Parliament of India or the Rajya
            Sabha Secretariat.
          </strong>
        </p>
        <p>
          Questions and answers are reproduced from Parliamentary Debates, Rajya
          Sabha Official Report (Part-I), with the Report’s own credit line on
          every question. Coverage: {COVERAGE}.{" "}
          <Link to="/about">About the data</Link>
        </p>
        <p>
          <a href={REPO}>Source code on GitHub</a>
        </p>
      </footer>
    </div>
  );
}

/** "*86" for starred questions, as the Report prints them; "4000" for unstarred. */
export function printedNumber(kind: KindCode, number: string): string {
  return kind === "unstarred" ? number : `*${number}`;
}

const STATUS_NOTE = {
  verified: null,
  unverified: "Text unverified: read the official PDF",
  withheld: "Text in the official PDF only",
} as const;

/** A list of questions, number hung in the margin as on the printed list. */
export function QuestionList({
  questions,
  showDate = true,
}: {
  questions: Question[];
  showDate?: boolean;
}) {
  return (
    <ol className="qlist">
      {questions.map((q) => (
        <li
          key={q.id}
          className={
            q.kind === "unstarred"
              ? "qlist__item"
              : "qlist__item qlist__item--starred"
          }
        >
          <span className="qlist__no" aria-hidden="true">
            {printedNumber(q.kind, q.number)}
          </span>
          <div>
            <Link to={`/questions/${q.id}`} className="qlist__subject">
              <span className="sr-only">
                {KIND_LABEL[q.kind]} question {q.number}:{" "}
              </span>
              {q.subject}
            </Link>
            <p className="qlist__meta">
              {KIND_LABEL[q.kind]}
              {showDate && <>, {longDate(q.date)}</>}. Ministry of{" "}
              {q.ministry.name}.
              {q.members.length > 0 && (
                <> Asked by {q.members.map((m) => m.name).join(", ")}.</>
              )}
            </p>
            {STATUS_NOTE[q.status] && (
              <p className="qlist__flag">{STATUS_NOTE[q.status]}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Questions grouped under their sitting dates, newest first. */
export function Timeline({ questions }: { questions: Question[] }) {
  const days = new Map<string, Question[]>();
  for (const q of questions) days.set(q.date, [...(days.get(q.date) ?? []), q]);
  return (
    <ol className="timeline">
      {[...days].map(([date, qs]) => (
        <li key={date} className="timeline__day">
          <h3 className="timeline__date">
            <time dateTime={date}>{longDate(date)}</time>
            <span className="timeline__count">
              {" "}
              ({plural(qs.length, "question")})
            </span>
          </h3>
          <QuestionList questions={qs} showDate={false} />
        </li>
      ))}
    </ol>
  );
}

/** A plain two-column count table. Rows come in the order given (never by size). */
export function CountTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string;
  rows: { label: ReactNode; count: number; key: string }[];
}) {
  return (
    <table className="counts">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{head}</th>
          <th scope="col">Questions</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row">{r.label}</th>
            <td>{r.count.toLocaleString("en-IN")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const KIND_ORDER: KindCode[] = ["oral", "starred", "unstarred"];
