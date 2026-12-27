CREATE TABLE "cash_movements" (
	"user_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"amount_brl" numeric(22, 8) NOT NULL,
	"usd_brl_rate" numeric(22, 8),
	"applied_on" date NOT NULL,
	"reversed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_movements_user_id_operation_id_pk" PRIMARY KEY("user_id","operation_id")
);
--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;