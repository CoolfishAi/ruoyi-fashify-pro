CREATE TABLE "infra_codegen_column" (
	"id" serial PRIMARY KEY NOT NULL,
	"table_id" integer NOT NULL,
	"column_name" varchar(128) NOT NULL,
	"column_comment" varchar(255) DEFAULT '' NOT NULL,
	"data_type" varchar(64) NOT NULL,
	"ts_type" varchar(32) DEFAULT 'string' NOT NULL,
	"max_length" integer,
	"nullable" boolean DEFAULT false NOT NULL,
	"primary_key" boolean DEFAULT false NOT NULL,
	"ordinal_position" integer DEFAULT 0 NOT NULL,
	"html_type" varchar(32) DEFAULT 'input' NOT NULL,
	"dict_type" varchar(128) DEFAULT '' NOT NULL,
	"list_operation" boolean DEFAULT false NOT NULL,
	"list_operation_condition" varchar(16) DEFAULT '=' NOT NULL,
	"list_operation_result" boolean DEFAULT true NOT NULL,
	"create_operation" boolean DEFAULT true NOT NULL,
	"update_operation" boolean DEFAULT true NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "infra_codegen_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"table_name" varchar(128) NOT NULL,
	"table_comment" varchar(255) DEFAULT '' NOT NULL,
	"module_name" varchar(64) DEFAULT 'biz' NOT NULL,
	"business_name" varchar(64) NOT NULL,
	"class_name" varchar(64) NOT NULL,
	"author" varchar(64) DEFAULT 'ruoyi' NOT NULL,
	"template_type" varchar(32) DEFAULT 'crud' NOT NULL,
	"is_tenant_scoped" boolean DEFAULT true NOT NULL,
	"remark" varchar(500) DEFAULT '' NOT NULL,
	"creator" varchar(64) DEFAULT '' NOT NULL,
	"create_time" timestamp with time zone DEFAULT now() NOT NULL,
	"updater" varchar(64) DEFAULT '' NOT NULL,
	"update_time" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_infra_codegen_col_table" ON "infra_codegen_column" USING btree ("table_id","ordinal_position");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_infra_codegen_table_name" ON "infra_codegen_table" USING btree ("table_name") WHERE deleted = false;