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
  return (
    <Shell>
      <div className="hero">
        <h1 className="hero__title" id="find">
          What members asked, and what ministers answered.
        </h1>
        <p className="lede">
          {plural(total, "question")} put down in the Rajya Sabha, each with the
          government’s answer as printed in the Official Report. {COVERAGE}.
        </p>
      </div>
      <SearchForm
        headingId="find"
        filters={{ q: "", ministry: "", member: "", kind: "", date: "" }}
        options={{ dates, ministries }}
      />

      <section className="browse" aria-labelledby="days">
        <h2 id="days">Questions by sitting day</h2>
        <ol className="days">
          {dates.map((d) => (
            <li key={d}>
              <Link to={searchHref({ date: d })}>{longDate(d)}</Link>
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
