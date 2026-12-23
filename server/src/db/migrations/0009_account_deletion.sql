CREATE TABLE `account_deletions` (
	`token_subject_hash` text PRIMARY KEY NOT NULL,
	`clerk_user_id` text,
	`blocked_until` integer NOT NULL
);
