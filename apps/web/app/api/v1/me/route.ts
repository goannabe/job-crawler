import { apiRoute } from "@/lib/api/handler";

export const dynamic = "force-dynamic";

export const GET = apiRoute({ limit: "read", user: true }, async (_req, _ctx, user) => {
  const { id, name, email, image, role } = user!;
  return Response.json({ id, name, email, image, role });
});
