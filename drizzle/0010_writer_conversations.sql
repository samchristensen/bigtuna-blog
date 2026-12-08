CREATE TABLE "writer_conversations" (
	"brainstorm_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "writer_conversations_brainstorm_id_agent_pk" PRIMARY KEY("brainstorm_id","agent")
);
--> statement-breakpoint
ALTER TABLE "writer_conversations" ADD CONSTRAINT "writer_conversations_brainstorm_id_brainstorms_id_fk" FOREIGN KEY ("brainstorm_id") REFERENCES "public"."brainstorms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The assistant's old transcripts (AI SDK messages) are dropped: conversations now live in Kerby.
UPDATE "brainstorms" SET "messages" = '[]'::jsonb WHERE "messages" <> '[]'::jsonb;
