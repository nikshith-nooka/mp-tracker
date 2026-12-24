import { Link } from "react-router";
import { plural } from "../lib/format";
import { ix } from "../lib/index.server";
import { COVERAGE, Shell } from "../shell";
import type { Route } from "./+types/members";

export function loader() {
  const counts = new Map<string, number>();
  for (const q of ix.questions)
    for (const m of q.members)
      counts.set(m.slug, (counts.get(m.slug) ?? 0) + 1);
  // Alphabetical by name (without honorific), never by count.
  return {
    members: ix.members.map((m) => ({
      slug: m.slug,
      name: m.name,
      count: counts.get(m.slug) ?? 0,
    })),
  };
}

export function meta(): Route.MetaDescriptors {
  return [{ title: "Members | MP Tracker" }];
}

export default function Members({ loaderData }: Route.ComponentProps) {
  return (
    <Shell>
      <h1 className="title">Members who asked questions</h1>
      <p className="lede">
        {plural(loaderData.members.length, "name")} as printed in the Report, in
        alphabetical order. {COVERAGE}. A count says how many questions name the
        member; it doesn’t measure their work.
      </p>
      <ul className="index">
        {loaderData.members.map((m) => (
          <li key={m.slug}>
            <Link to={`/members/${m.slug}`}>{m.name}</Link>{" "}
            <span className="index__n">{plural(m.count, "question")}</span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
