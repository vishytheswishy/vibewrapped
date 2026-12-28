CREATE TABLE "leader" (
	"user_id" text NOT NULL,
	"year" integer NOT NULL,
	"percent" integer NOT NULL,
	"kind" text NOT NULL,
	"lines" integer NOT NULL,
	"language" text,
	CONSTRAINT "leader_user_id_year_pk" PRIMARY KEY("user_id","year")
);
--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "login" text;--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "contributions" integer;--> statement-breakpoint
ALTER TABLE "leader" ADD CONSTRAINT "leader_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leader_year_percent_index" ON "leader" USING btree ("year","percent");