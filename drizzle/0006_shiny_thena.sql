CREATE TYPE "public"."viewer_kind" AS ENUM('anonymous', 'reader');--> statement-breakpoint
CREATE TABLE "post_views" (
	"id" uuid PRIMARY KEY NOT NULL,
	"post_id" uuid NOT NULL,
	"viewer_kind" "viewer_kind" NOT NULL,
	"user_id" text,
	"visitor" text NOT NULL,
	"referrer" text,
	"engaged_ms" integer DEFAULT 0 NOT NULL,
	"read_pct" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "view_salts" (
	"day" date PRIMARY KEY NOT NULL,
	"salt" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "post_views" ADD CONSTRAINT "post_views_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_views" ADD CONSTRAINT "post_views_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_views_post_created_idx" ON "post_views" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "post_views_created_idx" ON "post_views" USING btree ("created_at");