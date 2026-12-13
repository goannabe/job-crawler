ALTER TABLE "sources" ADD COLUMN "public_visible" BOOLEAN NOT NULL DEFAULT true;

UPDATE "sources" SET "public_visible" = false WHERE "type" = 'apify';
