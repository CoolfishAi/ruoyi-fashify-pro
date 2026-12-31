CREATE TABLE "sys_tenant" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"package_id" integer DEFAULT 1 NOT NULL,
	"contact_name" varchar(64) DEFAULT '' NOT NULL,
	"contact_mobile" varchar(32) DEFAULT '' NOT NULL,
	"domain" varchar(128) DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"account_count" integer DEFAULT 100 NOT NULL,
	"expire_time" timestamp with time zone NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_tenant_package" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"menu_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_dept" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer DEFAULT 0 NOT NULL,
	"name" varchar(64) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"leader" varchar(64) DEFAULT '' NOT NULL,
	"phone" varchar(32) DEFAULT '' NOT NULL,
	"email" varchar(128) DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_post" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(64) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_user_post" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"post_id" integer NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_role" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"code" varchar(64) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"data_scope" integer DEFAULT 1 NOT NULL,
	"data_scope_dept_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_role_menu" (
	"id" serial PRIMARY KEY NOT NULL,
	"role_id" integer NOT NULL,
	"menu_id" integer NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_user" (
	"id" serial PRIMARY KEY NOT NULL,
	"username" varchar(64) NOT NULL,
	"password" varchar(255) NOT NULL,
	"nickname" varchar(64) NOT NULL,
	"dept_id" integer DEFAULT 1 NOT NULL,
	"mobile" varchar(32) DEFAULT '' NOT NULL,
	"email" varchar(128) DEFAULT '' NOT NULL,
	"avatar" varchar(512) DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_user_role" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"role_id" integer NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_menu" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer DEFAULT 0 NOT NULL,
	"name" varchar(64) NOT NULL,
	"permission" varchar(128) DEFAULT '' NOT NULL,
	"type" integer DEFAULT 1 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"path" varchar(255) DEFAULT '' NOT NULL,
	"component" varchar(255) DEFAULT '' NOT NULL,
	"icon" varchar(64) DEFAULT '' NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"keep_alive" boolean DEFAULT true NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_dict_data" (
	"id" serial PRIMARY KEY NOT NULL,
	"dict_type" varchar(64) NOT NULL,
	"label" varchar(64) NOT NULL,
	"value" varchar(64) NOT NULL,
	"color_type" varchar(32) DEFAULT '' NOT NULL,
	"css_class" varchar(64) DEFAULT '' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_dict_type" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"type" varchar(64) NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "sys_dict_type_type_unique" UNIQUE("type")
);
--> statement-breakpoint
CREATE TABLE "sys_notice" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar(128) NOT NULL,
	"type" integer DEFAULT 1 NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sys_notify_message" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"title" varchar(128) NOT NULL,
	"content" text NOT NULL,
	"read_status" boolean DEFAULT false NOT NULL,
	"read_time" timestamp with time zone,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_config" (
	"id" serial PRIMARY KEY NOT NULL,
	"category" varchar(64) DEFAULT 'system' NOT NULL,
	"name" varchar(64) NOT NULL,
	"key" varchar(128) NOT NULL,
	"value" varchar(512) NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "infra_config_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "infra_login_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer DEFAULT 0 NOT NULL,
	"username" varchar(64) DEFAULT '' NOT NULL,
	"result" integer DEFAULT 0 NOT NULL,
	"message" varchar(255) DEFAULT '' NOT NULL,
	"ip" varchar(64) DEFAULT '' NOT NULL,
	"user_agent" varchar(512) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_operate_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer DEFAULT 0 NOT NULL,
	"username" varchar(64) DEFAULT '' NOT NULL,
	"module" varchar(64) DEFAULT '' NOT NULL,
	"method" varchar(16) DEFAULT '' NOT NULL,
	"url" varchar(255) DEFAULT '' NOT NULL,
	"ip" varchar(64) DEFAULT '' NOT NULL,
	"user_agent" varchar(512) DEFAULT '' NOT NULL,
	"duration" integer DEFAULT 0 NOT NULL,
	"result_code" integer DEFAULT 0 NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_file" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"path" varchar(512) NOT NULL,
	"url" varchar(1024) NOT NULL,
	"mime_type" varchar(128) DEFAULT 'application/octet-stream' NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"storage" varchar(32) DEFAULT 'local' NOT NULL,
	"folder" varchar(64) DEFAULT 'default' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"tenant_id" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_job" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"handler_name" varchar(64) NOT NULL,
	"handler_param" varchar(512) DEFAULT '' NOT NULL,
	"cron_expression" varchar(64) NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_job_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"handler_name" varchar(64) NOT NULL,
	"handler_param" varchar(512) DEFAULT '' NOT NULL,
	"status" integer DEFAULT 0 NOT NULL,
	"duration" integer DEFAULT 0 NOT NULL,
	"result" text DEFAULT '' NOT NULL,
	"begin_time" timestamp with time zone DEFAULT now() NOT NULL,
	"end_time" timestamp with time zone DEFAULT now() NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_sys_dept_tenant_parent" ON "sys_dept" USING btree ("tenant_id","parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_post_tenant_code" ON "sys_post" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_user_post" ON "sys_user_post" USING btree ("tenant_id","user_id","post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_role_tenant_code" ON "sys_role" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_role_menu" ON "sys_role_menu" USING btree ("tenant_id","role_id","menu_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_user_tenant_username" ON "sys_user" USING btree ("tenant_id","username");--> statement-breakpoint
CREATE INDEX "idx_sys_user_tenant_dept" ON "sys_user" USING btree ("tenant_id","dept_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sys_user_role" ON "sys_user_role" USING btree ("tenant_id","user_id","role_id");--> statement-breakpoint
CREATE INDEX "idx_sys_dict_data_type" ON "sys_dict_data" USING btree ("dict_type");--> statement-breakpoint
CREATE INDEX "idx_sys_notify_user" ON "sys_notify_message" USING btree ("tenant_id","user_id","read_status");--> statement-breakpoint
CREATE INDEX "idx_infra_loginlog_tenant_time" ON "infra_login_log" USING btree ("tenant_id","create_time");--> statement-breakpoint
CREATE INDEX "idx_infra_oplog_tenant_time" ON "infra_operate_log" USING btree ("tenant_id","create_time");--> statement-breakpoint
CREATE INDEX "idx_infra_file_tenant_folder" ON "infra_file" USING btree ("tenant_id","folder");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_infra_job_name" ON "infra_job" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_infra_job_log_job" ON "infra_job_log" USING btree ("job_id","create_time");