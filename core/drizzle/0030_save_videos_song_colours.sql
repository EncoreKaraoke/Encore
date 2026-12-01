PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_room_settings` (
	`room_id` text PRIMARY KEY NOT NULL,
	`queue_order` text DEFAULT 'fair' NOT NULL,
	`tv_progress_style` text DEFAULT 'edge' NOT NULL,
	`tv_background_style` text DEFAULT 'off' NOT NULL,
	`tv_background_color` text DEFAULT '#001d31' NOT NULL,
	`tv_background_dim` real DEFAULT 0 NOT NULL,
	`tv_visualizer` text DEFAULT 'glow' NOT NULL,
	`song_intro_enabled` integer DEFAULT true NOT NULL,
	`song_intro_ms` integer DEFAULT 2500 NOT NULL,
	`max_quality_rank` integer,
	`lyrics_ball` text DEFAULT 'off' NOT NULL,
	`lyrics_highlight` text DEFAULT 'word' NOT NULL,
	`lyrics_lead_ms` integer DEFAULT 40 NOT NULL,
	`lyrics_scale_pct` integer DEFAULT 100 NOT NULL,
	`lyrics_font` text DEFAULT 'system' NOT NULL,
	`lyrics_case` text DEFAULT 'natural' NOT NULL,
	`lyrics_romanization` integer DEFAULT true NOT NULL,
	`lyrics_translation` integer DEFAULT false NOT NULL,
	`lyrics_lines_before` integer DEFAULT 2 NOT NULL,
	`lyrics_lines_after` integer DEFAULT 2 NOT NULL,
	`guide_level_default` real DEFAULT 0 NOT NULL,
	`loudness_normalization` integer DEFAULT false NOT NULL,
	`presence_grace_minutes` integer DEFAULT 90 NOT NULL,
	`tv_reactions` integer DEFAULT true NOT NULL,
	`tv_chorus` integer DEFAULT false NOT NULL,
	`up_for_grabs` integer DEFAULT true NOT NULL,
	`who_can_skip` text DEFAULT 'everyone' NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_room_settings`("room_id", "queue_order", "tv_progress_style", "tv_background_style", "tv_background_color", "tv_background_dim", "tv_visualizer", "song_intro_enabled", "song_intro_ms", "max_quality_rank", "lyrics_ball", "lyrics_highlight", "lyrics_lead_ms", "lyrics_scale_pct", "lyrics_font", "lyrics_case", "lyrics_romanization", "lyrics_translation", "lyrics_lines_before", "lyrics_lines_after", "guide_level_default", "loudness_normalization", "presence_grace_minutes", "tv_reactions", "tv_chorus", "up_for_grabs", "who_can_skip") SELECT "room_id", "queue_order", "tv_progress_style", "tv_background_style", "tv_background_color", "tv_background_dim", "tv_visualizer", "song_intro_enabled", "song_intro_ms", "max_quality_rank", "lyrics_ball", "lyrics_highlight", "lyrics_lead_ms", "lyrics_scale_pct", "lyrics_font", "lyrics_case", "lyrics_romanization", "lyrics_translation", "lyrics_lines_before", "lyrics_lines_after", "guide_level_default", "loudness_normalization", "presence_grace_minutes", "tv_reactions", "tv_chorus", "up_for_grabs", "who_can_skip" FROM `room_settings`;--> statement-breakpoint
DROP TABLE `room_settings`;--> statement-breakpoint
ALTER TABLE `__new_room_settings` RENAME TO `room_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `global_settings` ADD `save_music_videos` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Proposal 31, by hand: a room that never chose a visualizer gets Song colours' Glow; one that did keeps its shape, and the
-- visualizer becomes Song colours, in the room default and in a song's own override alike.
UPDATE `room_settings` SET `tv_visualizer` = 'glow' WHERE `tv_background_style` <> 'visualizer';--> statement-breakpoint
UPDATE `room_settings` SET `tv_background_style` = 'song' WHERE `tv_background_style` = 'visualizer';--> statement-breakpoint
UPDATE `playback_state` SET `background` = 'song' WHERE `background` = 'visualizer';