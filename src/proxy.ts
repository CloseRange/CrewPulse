import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  if (process.env.NODE_ENV !== "development" &&
    (request.nextUrl.pathname === "/debug/permissions" || request.nextUrl.pathname.startsWith("/debug/permissions/"))) {
    return new NextResponse(null, { status: 404 });
  }
  if (["/forgot-password", "/reset-password", "/accept-invitation", "/auth/callback"].includes(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next({ request });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
