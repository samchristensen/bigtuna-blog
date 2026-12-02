CREATE TABLE "post_invites" (
	"post_id" uuid NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_invites_post_id_email_pk" PRIMARY KEY("post_id","email")
);
--> statement-breakpoint
ALTER TABLE "post_invites" ADD CONSTRAINT "post_invites_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_invites_email_idx" ON "post_invites" USING btree ("email");