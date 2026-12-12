ALTER TABLE "post_revisions" ADD COLUMN "author" text DEFAULT 'human' NOT NULL;--> statement-breakpoint
ALTER TABLE "post_revisions" ADD COLUMN "number" integer;--> statement-breakpoint
ALTER TABLE "post_revisions" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "post_revisions" ADD COLUMN "edits" jsonb;--> statement-breakpoint
ALTER TABLE "post_revisions" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "post_revisions_post_number_idx" ON "post_revisions" USING btree ("post_id","number");--> statement-breakpoint
UPDATE "post_revisions" r SET "number" = s.n FROM (SELECT id, row_number() OVER (PARTITION BY post_id ORDER BY created_at) AS n FROM "post_revisions") s WHERE r.id = s.id;--> statement-breakpoint
UPDATE "post_revisions" SET "updated_at" = "created_at";
--> statement-breakpoint
UPDATE "post_revisions" SET "published_at" = "created_at" WHERE "reason" IN ('publish', 'schedule');