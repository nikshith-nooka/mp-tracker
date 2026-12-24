import { Link } from "react-router";
import { plural } from "../lib/format";
import { ix } from "../lib/index.server";
import { countBy } from "../lib/search";
import { COVERAGE, Shell } from "../shell";
import type { Route } from "./+types/ministries";

export function loader() {
  const counts = countBy(ix.questions, (q) => q.ministry.slug);
  return {
    ministries: ix.ministries.map((m) => ({
      ...m,
      count: counts.get(m.slug) ?? 0,
    })),
  };
}

export function meta(): Route.MetaDescriptors {
  return [{ title: "Ministries | MP Tracker" }];
}

export default function Ministries({ loaderData }: Route.ComponentProps) {
  return (
    <Shell>
      <h1 className="title">Ministries that answered</h1>
      <p className="lede">
        Ministry names as the Report’s index gives them, in alphabetical order.{" "}
        {COVERAGE}.
      </p>
      <ul className="index">
        {loaderData.ministries.map((m) => (
          <li key={m.slug}>
            <Link to={`/ministries/${m.slug}`}>{m.name}</Link>{" "}
            <span className="index__n">{plural(m.count, "question")}</span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
