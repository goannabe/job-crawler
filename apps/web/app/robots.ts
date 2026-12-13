import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

const INDEXABLE_ASSETS = ["/icon.svg", "/apple-icon", "/opengraph-image", "/twitter-image"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/$", ...INDEXABLE_ASSETS], disallow: "/" },
    sitemap: new URL("/sitemap.xml", siteUrl()).href,
  };
}
