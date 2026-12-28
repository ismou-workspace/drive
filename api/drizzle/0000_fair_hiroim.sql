CREATE TABLE `app_keys` (
	`kid` text PRIMARY KEY NOT NULL,
	`private_jwk` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`account_email` text NOT NULL,
	`account_name` text NOT NULL,
	`account_avatar` text NOT NULL,
	`account_locale` text DEFAULT 'en' NOT NULL,
	`compact_rows` integer DEFAULT false NOT NULL,
	`reduced_motion` integer DEFAULT false NOT NULL,
	`notification_level` text DEFAULT 'important' NOT NULL,
	`administrator` integer DEFAULT false NOT NULL,
	`permissions` text NOT NULL,
	`id_token` text NOT NULL,
	`sid` text NOT NULL,
	`access_token` text NOT NULL,
	`refresh_token` text,
	`access_token_expires_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_sessions_expires_at_index` ON `app_sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `app_sessions_sid_index` ON `app_sessions` (`sid`);--> statement-breakpoint
CREATE TABLE `app_sign_in_attempts` (
	`state` text PRIMARY KEY NOT NULL,
	`code_verifier` text NOT NULL,
	`return_path` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `drive_item_versions` (
	`item_id` text NOT NULL,
	`version` integer NOT NULL,
	`file_id` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`created_by_account_id` text NOT NULL,
	`created_by_app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`replaced_at` integer NOT NULL,
	PRIMARY KEY(`item_id`, `version`)
);
--> statement-breakpoint
CREATE INDEX `drive_item_versions_replaced_index` ON `drive_item_versions` (`replaced_at`);--> statement-breakpoint
CREATE TABLE `drive_items` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`family` text NOT NULL,
	`parent_id` text,
	`path` text NOT NULL,
	`owner_id` text NOT NULL,
	`file_id` text,
	`thumbnail_file_id` text,
	`content_type` text,
	`size` integer,
	`thumbnail_size` integer,
	`width` integer,
	`height` integer,
	`duration_ms` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`version_made_at` integer NOT NULL,
	`version_by_account_id` text NOT NULL,
	`version_by_app_id` text NOT NULL,
	`content_changed_at` integer,
	`indexed_file_id` text,
	`in_trash` integer DEFAULT false NOT NULL,
	`trashed_at` integer,
	`expires_at` integer,
	`trashed_by_account_id` text,
	`created_by_account_id` text NOT NULL,
	`created_by_app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `drive_items_owner_parent_index` ON `drive_items` (`owner_id`,`parent_id`);--> statement-breakpoint
CREATE INDEX `drive_items_parent_index` ON `drive_items` (`parent_id`);--> statement-breakpoint
CREATE INDEX `drive_items_path_index` ON `drive_items` (`path`);--> statement-breakpoint
CREATE INDEX `drive_items_owner_trashed_index` ON `drive_items` (`owner_id`,`trashed_at`);--> statement-breakpoint
CREATE INDEX `drive_items_expires_index` ON `drive_items` (`expires_at`);--> statement-breakpoint
CREATE INDEX `drive_items_owner_live_updated_index` ON `drive_items` (`owner_id`,`in_trash`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `drive_items_name_in_folder_index` ON `drive_items` (`parent_id`,`name_key`) WHERE "drive_items"."in_trash" = 0 and "drive_items"."parent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `drive_items_name_at_top_index` ON `drive_items` (`owner_id`,`name_key`) WHERE "drive_items"."in_trash" = 0 and "drive_items"."parent_id" is null;--> statement-breakpoint
CREATE TABLE `drive_preferences` (
	`account_id` text PRIMARY KEY NOT NULL,
	`new_files_in` text DEFAULT 'drive' NOT NULL,
	`trash_days` integer DEFAULT 30 NOT NULL,
	`open_with` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `drive_item_search` USING fts5(item_id UNINDEXED, name, text, tokenize = "unicode61 remove_diacritics 2");
