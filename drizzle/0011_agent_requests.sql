CREATE TYPE "public"."mcp_endpoint" AS ENUM('public', 'private');--> statement-breakpoint
CREATE TABLE "agent_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint" "mcp_endpoint" NOT NULL,
	"client" text NOT NULL,
	"client_name" text,
	"client_version" text,
	"method" text NOT NULL,
	"tool" text,
	"user_id" text,
	"visitor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_requests" ADD CONSTRAINT "agent_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_requests_created_idx" ON "agent_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "agent_requests_visitor_idx" ON "agent_requests" USING btree ("visitor","created_at");