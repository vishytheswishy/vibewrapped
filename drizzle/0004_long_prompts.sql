UPDATE "sample" SET "data" = jsonb_set("data", '{habits,long}', '0') WHERE "data" ? 'habits' AND NOT "data"->'habits' ? 'long';
