import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Called by the import scripts after they finish, so the site shows new data straight away:
 *   POST /api/revalidate   with header  Authorization: Bearer <REVALIDATE_SECRET>
 */
export async function POST(request: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false }, { status: 401 });
  // Expire at once rather than serving the old copy while a new one is built: every page must show the same
  // published grades, not a mix of old and new depending on which was visited first.
  for (const tag of ["grades", "clubs", "people", "national", "competitions"]) revalidateTag(tag, { expire: 0 });
  return NextResponse.json({ ok: true });
}
