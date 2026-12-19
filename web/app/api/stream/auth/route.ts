import { NextResponse } from "next/server";

const VALID_STREAM_KEY = "secret123"; // Mock key for local Issue #19 testing

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Only check the key when someone tries to publish (start a stream)
    if (body.action === "publish") {
      const query = body.query || "";
      const params = new URLSearchParams(query);
      const token = params.get("key");

      if (token !== VALID_STREAM_KEY) {
        return new NextResponse("Unauthorized: Invalid stream key", {
          status: 401,
        });
      }
    }

    return new NextResponse("OK", { status: 200 });
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }
}
