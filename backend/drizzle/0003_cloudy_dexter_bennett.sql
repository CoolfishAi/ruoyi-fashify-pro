CREATE TABLE "infra_msg_channel" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"channel_type" varchar(32) NOT NULL,
	"provider" varchar(32) NOT NULL,
	"config_json" text DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_msg_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"channel_code" varchar(64) NOT NULL,
	"channel_type" varchar(32) NOT NULL,
	"template_code" varchar(64) DEFAULT '' NOT NULL,
	"recipient" varchar(255) NOT NULL,
	"subject" varchar(255) DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"error_msg" varchar(1000) DEFAULT '' NOT NULL,
	"send_time" timestamp with time zone DEFAULT now() NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_msg_template" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"channel_code" varchar(64) NOT NULL,
	"subject" varchar(255) DEFAULT '' NOT NULL,
	"content" text NOT NULL,
	"params" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sys_user" ADD COLUMN "totp_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sys_user" ADD COLUMN "totp_secret" varchar(255) DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_infra_msg_channel_code" ON "infra_msg_channel" USING btree ("code") WHERE deleted = false;--> statement-breakpoint
CREATE INDEX "idx_infra_msg_log_tenant_time" ON "infra_msg_log" USING btree ("tenant_id","create_time");--> statement-breakpoint
CREATE INDEX "idx_infra_msg_log_create_time" ON "infra_msg_log" USING btree ("create_time");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_infra_msg_template_code" ON "infra_msg_template" USING btree ("code") WHERE deleted = false;