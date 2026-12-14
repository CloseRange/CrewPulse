const routes = new Set(["/dashboard", "/tasks", "/approvals", "/employees", "/teams", "/training", "/time-off",
  "/calendar", "/communication", "/recognition", "/reports", "/settings", "/settings/roles", "/settings/support",
  "/support", "/employees/[id]", "/teams/[id]"]);

export function supportRoute(path: string) {
  const pathname = path.split(/[?#]/, 1)[0];
  if (routes.has(pathname)) return pathname;
  if (/^\/employees\/[1-9]\d*$/.test(pathname)) return "/employees/[id]";
  if (/^\/teams\/[1-9]\d*$/.test(pathname)) return "/teams/[id]";
  const section = `/${pathname.split("/")[1] ?? ""}`;
  return routes.has(section) ? section : "/";
}
