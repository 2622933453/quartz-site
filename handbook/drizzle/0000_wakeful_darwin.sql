CREATE TABLE `comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day` text NOT NULL,
	`reply` integer,
	`nickname` text NOT NULL,
	`body` text NOT NULL,
	`owner` integer DEFAULT 0 NOT NULL,
	`secret` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'visible' NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `comments_day` ON `comments` (`day`,`reply`,`status`,`id`);--> statement-breakpoint
CREATE TABLE `throttles` (
	`key` text PRIMARY KEY NOT NULL,
	`last` integer NOT NULL,
	`count` integer NOT NULL
);
