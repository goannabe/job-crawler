import { SEED_SOURCES } from "@ujc/core";
import { closeDb, useDirectDatabase } from "@ujc/core/db";
import { seedSources } from "@ujc/core/seed";

useDirectDatabase();

const inserted = await seedSources();
console.log(
  `Seeded ${inserted.length} new source(s) (${SEED_SOURCES.length - inserted.length} already existed).`,
);
for (const key of inserted) console.log(`  + ${key}`);
await closeDb();
