UPDATE "sample" SET "data" = jsonb_set("data", '{habits,handsOff}', '0') WHERE "data" ? 'habits' AND NOT "data"->'habits' ? 'handsOff';
--> statement-breakpoint
UPDATE "sample" SET "session_id" = left(encode(sha256(convert_to("session_id", 'UTF8')), 'hex'), 32), "data" = jsonb_set("data", '{id}', to_jsonb(left(encode(sha256(convert_to("session_id", 'UTF8')), 'hex'), 32))) WHERE "session_id" LIKE '%-%';
