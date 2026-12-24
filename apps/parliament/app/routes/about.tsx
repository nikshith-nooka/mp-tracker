import { Link } from "react-router";
import { ix } from "../lib/index.server";
import { plural } from "../lib/format";
import { COVERAGE, REPO, Shell } from "../shell";
import type { Route } from "./+types/about";

export function loader() {
  const n = (s: string) => ix.questions.filter((q) => q.status === s).length;
  return {
    total: ix.questions.length,
    withheld: n("withheld"),
    unverified: n("unverified"),
  };
}

export function meta(): Route.MetaDescriptors {
  return [{ title: "About the data | MP Tracker" }];
}

const DISCLAIMER =
  "https://sansad.in/uploads/Disclaimer_RSD_FV_ENGLISH_6720645cc7.pdf";

export default function About({ loaderData }: Route.ComponentProps) {
  const { total, withheld, unverified } = loaderData;
  return (
    <Shell>
      <h1 className="title">About the data</h1>
      <div className="prose">
        <p>
          <strong>
            Not an official website of the Parliament of India or the Rajya
            Sabha Secretariat.
          </strong>{" "}
          It is an independent, non-commercial project.
        </p>

        <h2>What is here</h2>
        <p>
          {plural(total, "question")} from the Rajya Sabha: {COVERAGE}. Each
          question and its answer come from that day’s Parliamentary Debates,
          Rajya Sabha Official Report (Part-I), published on{" "}
          <a href="https://sansad.in/rs/debates/officials">sansad.in</a>. Each
          question page shows the Report’s credit line and links to the PDF it
          came from.
        </p>

        <h2>On what terms</h2>
        <p>
          The Rajya Sabha Debates <a href={DISCLAIMER}>Disclaimer</a> says:
        </p>
        <blockquote>
          <p>
            No formal permission is required to use the content provided that
            the material is appropriately attributed. Suitable acknowledgement
            is required … in the following form:- “Reproduced from Parliamentary
            Debates, Rajya Sabha Official Report Session/Vol.____,
            No.____,Date_________from pg ___ to Pg ___”.
          </p>
          <p>
            There must be faithful verbatim reproduction. No editing etc. is
            allowed of the matter.
          </p>
        </blockquote>
        <p>
          So the text is shown exactly as extracted, with that credit line, and
          nothing in it is edited. Where the extracted text can’t be trusted to
          match the printed page, it isn’t presented as the official text:{" "}
          {plural(withheld, "question")} show only the PDF link, and{" "}
          {plural(unverified, "question")} (mostly answers with tables) show the
          PDF link first and the extracted text only behind a label saying it is
          unverified. The PDF is always the authority.
        </p>
        <p>
          No data from data.gov.in is used, so the Government Open Data Licence
          (GODL) does not apply here.
        </p>

        <h2>Lok Sabha and other sources</h2>
        <p>
          Lok Sabha text needs the Lok Sabha Secretariat’s permission, so this
          site only <Link to="/lok-sabha">links to sansad.in</Link>. Letters
          asking the Lok Sabha Secretariat, PRS Legislative Research and the
          Rajya Sabha Secretariat about reuse are drafts and have not been sent.
          They are in the repository’s{" "}
          <a href={`${REPO}/tree/main/docs/permissions`}>docs/permissions</a>.
        </p>

        <h2>Counts, not scores</h2>
        <p>
          Member and ministry pages count questions. They don’t rank, score or
          judge anyone: how many questions a member’s name is on says nothing
          about the rest of their work in the House.
        </p>

        <h2>Known gaps</h2>
        <ul>
          <li>Only session 267 of the Rajya Sabha.</li>
          <li>
            Member names are as printed, and the Report spells some names more
            than one way. Spellings that differ only in honorific, spacing or
            capitals are joined on one member page; other variants get their own
            page. Two members with the same name would share a page.
          </li>
          <li>
            How the data was collected and checked:{" "}
            <a href={`${REPO}/blob/main/docs/SOURCES.md`}>docs/SOURCES.md</a>.
          </li>
        </ul>
      </div>
    </Shell>
  );
}
