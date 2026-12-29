UPDATE "account" SET "github" = jsonb_build_object('contributions', "contributions", 'streak', NULL, 'daysOff', 0, 'features', 0, 'fixes', 0) WHERE "contributions" IS NOT NULL;--> statement-breakpoint
UPDATE "sample" SET "data" = jsonb_set("data", '{commits}', '{"features": 0, "fixes": 0, "other": 0}') WHERE NOT "data" ? 'commits';
