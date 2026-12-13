import { errorResponse } from "@/lib/api/http";

const notFound = () => errorResponse(404, "not_found", "No such API endpoint");

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
