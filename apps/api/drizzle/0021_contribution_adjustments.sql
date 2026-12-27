CREATE TABLE "contribution_adjustments" (
	"user_id" uuid NOT NULL,
	"month" text NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"currency" "currency" NOT NULL,
	"amount" numeric(22, 8) NOT NULL,
	"usd_brl_rate" numeric(22, 8),
	"note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contribution_adjustments_user_id_month_pk" PRIMARY KEY("user_id","month")
);
--> statement-breakpoint
ALTER TABLE "contribution_adjustments" ADD CONSTRAINT "contribution_adjustments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;