import { getAuth } from "@ujc/core/auth";

export const dynamic = "force-dynamic";

function handle(req: Request): Promise<Response> {
  try {
    return getAuth().handler(req);
  } catch (err) {
    console.error("auth: unavailable:", err instanceof Error ? err.message : "error");
    return Promise.resolve(
      Response.json(
        { error: { code: "auth_unavailable", message: "Sign-in is not available on this server" } },
        { status: 503 },
      ),
    );
  }
}

export const GET = handle;
export const POST = handle;
