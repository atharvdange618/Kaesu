DELETE FROM `invites`;--> statement-breakpoint
DROP INDEX `invites_code_hash_unique`;--> statement-breakpoint
ALTER TABLE `invites` DROP COLUMN `code_hash`;--> statement-breakpoint
ALTER TABLE `invites` ADD COLUMN `code` text NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `invites` ADD COLUMN `expires_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `invites_code_unique` ON `invites` (`code`);
