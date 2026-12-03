-- Hand-written (drizzle-kit generate --custom): database objects Drizzle does not model. See `posts` in src/db/schema.ts.

-- Existing posts: their last save is the best record there is of when they last changed.
UPDATE "posts" SET "changed_at" = "updated_at";--> statement-breakpoint

-- changed_at and version follow what readers can see. Invites (another table), tags (another table),
-- reviewed_version and saves that change nothing visible (updated_at) leave them alone.
CREATE FUNCTION "posts_touch_changed_at"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.changed_at := now();
  NEW.version := OLD.version + 1;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "posts_changed_at" BEFORE UPDATE ON "posts" FOR EACH ROW
WHEN (
  (OLD.title, OLD.description, OLD.content, OLD.slug, OLD.status, OLD.visibility, OLD.publish_at, OLD.is_project, OLD.repo_url, OLD.live_url, OLD.stack, OLD.cover_image, OLD.series_id, OLD.series_position)
  IS DISTINCT FROM
  (NEW.title, NEW.description, NEW.content, NEW.slug, NEW.status, NEW.visibility, NEW.publish_at, NEW.is_project, NEW.repo_url, NEW.live_url, NEW.stack, NEW.cover_image, NEW.series_id, NEW.series_position)
)
EXECUTE FUNCTION "posts_touch_changed_at"();--> statement-breakpoint

-- Plain text of a post's Tiptap JSON (src/lib/editor/schema.ts): every text node, space-separated.
CREATE FUNCTION "post_search_text"(doc jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(string_agg(t #>> '{}', ' '), '') FROM jsonb_path_query(doc, 'strict $.**.text') AS t
$$;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', "title"), 'A')
  || setweight(to_tsvector('english', "description"), 'B')
  || setweight(to_tsvector('english', post_search_text("content")), 'C')
) STORED;--> statement-breakpoint
CREATE INDEX "posts_search_idx" ON "posts" USING gin ("search");
