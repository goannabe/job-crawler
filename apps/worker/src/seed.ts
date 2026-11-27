import { SEED_SOURCES } from "@ujc/core";
import { closeDb, getDb, sources } from "@ujc/core/db";

const db = getDb();
const inserted = await db
  .insert(sources)
  .values(SEED_SOURCES)
  .onConflictDoNothing({ target: sources.key })
  .returning({ key: sources.key });
console.log(
  `Seeded ${inserted.length} new source(s) (${SEED_SOURCES.length - inserted.length} already existed).`,
);
for (const s of inserted) console.log(`  + ${s.key}`);
await closeDb();
