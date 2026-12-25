import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import type { Route } from "./+types/root";
import { Shell } from "./shell";
import "./app.css";

// Preload the body face so text paints in it the first time.
export const links = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  {
    rel: "preload",
    href: "/fonts/source-serif-4-latin-400-normal.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  {
    rel: "preload",
    href: "/fonts/rozha-one-latin-400-normal.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function meta({ error }: Route.MetaArgs): Route.MetaDescriptors {
  return error ? [{ title: "Page not found | MP Tracker" }] : [];
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <Shell>
      {missing && (
        // Hollow, as every number is whose text isn't here.
        <p className="sheet__no sheet__no--hollow" aria-hidden="true">
          404
        </p>
      )}
      <h1 className="title">
        {missing ? "There’s no page here" : "This page didn’t load"}
      </h1>
      <p className="lede">
        {missing
          ? "The link may be mistyped, or the question may not be in session 267."
          : "Try again in a moment."}{" "}
        <Link to="/search">Search the questions</Link>.
      </p>
    </Shell>
  );
}
