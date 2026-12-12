CREATE TABLE "owner_networks" (
	"hash" text PRIMARY KEY NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_requests" ADD COLUMN "own" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "post_views" ADD COLUMN "own" boolean DEFAULT false NOT NULL;