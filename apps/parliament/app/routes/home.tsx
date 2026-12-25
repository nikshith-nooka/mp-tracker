import { Link } from "react-router";
import { longDate, plural, searchHref } from "../lib/format";
import { ix } from "../lib/index.server";
import { SearchForm } from "../search-form";
import { COVERAGE, Shell } from "../shell";
import type { Route } from "./+types/home";

export function loader() {
  return {
    total: ix.questions.length,
    members: ix.members.length,
    dates: ix.dates,
    ministries: ix.ministries,
  };
}

const DESCRIPTION =
  "Search the questions Rajya Sabha members asked in session 267 and the answers ministers gave, reproduced verbatim from the Official Report.";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "MP Tracker: Rajya Sabha questions and answers" },
    { name: "description", content: DESCRIPTION },
  ];
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { total, dates, ministries } = loaderData;
  // The session's calendar: sitting days under their month, oldest first.
  const months = new Map<string, string[]>();
  for (const d of [...dates].sort()) {
    const month = longDate(d).slice(longDate(d).indexOf(" ") + 1);
    months.set(month, [...(months.get(month) ?? []), d]);
  }
  return (
    <Shell>
      <div className="hero">
        {/* The mark the Report prints before a starred question's number. */}
        <span className="hero__star" aria-hidden="true">
          *
        </span>
        <h1 className="hero__title" id="find">
          What members asked, and what ministers answered.
        </h1>
        <p className="lede">
          {plural(total, "question")} put down in the Rajya Sabha, each with the
          government’s answer as printed in the Official Report. {COVERAGE}.
        </p>
        <SearchForm
          headingId="find"
          filters={{ q: "", ministry: "", member: "", kind: "", date: "" }}
          options={{ dates, ministries }}
        />
      </div>

      <section className="browse" aria-labelledby="days">
        <h2 id="days">Questions by sitting day</h2>
        <ol className="months">
          {[...months].map(([month, days]) => (
            <li key={month} className="months__month">
              <h3 className="months__name">{month}</h3>
              <ol className="days">
                {days.map((d) => (
                  <li key={d}>
                    <Link to={searchHref({ date: d })} className="days__day">
                      <span aria-hidden="true">{Number(d.slice(8))}</span>
                      <span className="sr-only">{longDate(d)}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
        <p className="browse__more">
          Or browse by <Link to="/members">member</Link> or by{" "}
          <Link to="/ministries">ministry</Link>. Lok Sabha questions aren’t
          here: <Link to="/lok-sabha">why, and where to read them</Link>.
        </p>
      </section>
    </Shell>
  );
}
