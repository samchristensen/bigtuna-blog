ALTER TABLE "site_content" ADD COLUMN "greeting" text DEFAULT 'Hey, I''m Sam.' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_content" ADD COLUMN "about_card_title" text DEFAULT 'Want to know who''s behind the tuna?' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_content" ADD COLUMN "footer_tagline" text DEFAULT 'I bet you''re sick of tuna, right?' NOT NULL;