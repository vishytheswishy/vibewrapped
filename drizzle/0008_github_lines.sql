UPDATE "account" SET "github" = "github" || '{"lines": null}' WHERE "github" IS NOT NULL AND NOT "github" ? 'lines';
