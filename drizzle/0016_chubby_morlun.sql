-- Removes the free-standing "ideas" (conversations about no post) and their data.
DELETE FROM "brainstorms" WHERE "post_id" IS NULL;--> statement-breakpoint
ALTER TABLE "brainstorms" ALTER COLUMN "post_id" SET NOT NULL;
