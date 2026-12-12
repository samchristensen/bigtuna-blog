CREATE TABLE "comment_groups" (
	"comment_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	CONSTRAINT "comment_groups_comment_id_group_id_pk" PRIMARY KEY("comment_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "people_group_members" (
	"group_id" uuid NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_group_members_group_id_email_pk" PRIMARY KEY("group_id","email")
);
--> statement-breakpoint
CREATE TABLE "people_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "restricted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comment_groups" ADD CONSTRAINT "comment_groups_comment_id_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_groups" ADD CONSTRAINT "comment_groups_group_id_people_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."people_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people_group_members" ADD CONSTRAINT "people_group_members_group_id_people_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."people_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_groups_group_idx" ON "comment_groups" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "people_group_members_email_idx" ON "people_group_members" USING btree ("email");