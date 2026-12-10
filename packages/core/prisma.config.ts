import { defineConfig } from "prisma/config";
import { loadRootEnv } from "./src/load-env";

loadRootEnv();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_URL ?? "postgres://ujc:ujc@localhost:5434/ujc",
  },
});
