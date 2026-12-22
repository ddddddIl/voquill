ALTER TABLE user_preferences ADD COLUMN typing_newline_mode TEXT;
ALTER TABLE user_preferences ADD COLUMN clipboard_exclude_history INTEGER;
ALTER TABLE app_targets ADD COLUMN typing_newline_mode TEXT;
ALTER TABLE app_targets ADD COLUMN clipboard_exclude_history INTEGER;
