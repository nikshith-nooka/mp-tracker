import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("search", "routes/search.tsx"),
  route("questions/:id", "routes/question.tsx"),
  route("members", "routes/members.tsx"),
  route("members/:slug", "routes/member.tsx"),
  route("ministries", "routes/ministries.tsx"),
  route("ministries/:slug", "routes/ministry.tsx"),
  route("lok-sabha", "routes/lok-sabha.tsx"),
  route("about", "routes/about.tsx"),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
