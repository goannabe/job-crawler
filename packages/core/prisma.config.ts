import { defineConfig } from "prisma/config";
import { migrationDatabaseUrl } from "./src/db/url";
import { loadRootEnv } from "./src/load-env";

loadRootEnv();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: migrationDatabaseUrl(process.env),
  },
});
