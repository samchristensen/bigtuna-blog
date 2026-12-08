ALTER TABLE "brainstorms" ADD COLUMN "outline_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Drafts whose saved outline never reached the document (no outline note in it): offer it when the draft opens.
UPDATE "brainstorms" b SET "outline_pending" = true
FROM "posts" p
WHERE p."id" = b."post_id" AND p."status" = 'draft' AND jsonb_array_length(b."outline") > 0
  AND NOT jsonb_path_exists(p."content", '$.** ? (@.type == "beat")');
