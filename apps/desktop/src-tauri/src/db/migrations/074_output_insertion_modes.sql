ALTER TABLE user_preferences ADD COLUMN typing_newline_mode TEXT;
ALTER TABLE user_preferences ADD COLUMN clipboard_exclude_history INTEGER;
ALTER TABLE app_targets ADD COLUMN typing_newline_mode TEXT;
ALTER TABLE app_targets ADD COLUMN clipboard_exclude_history INTEGER;

UPDATE user_preferences
SET insertion_method = 'safe_paste'
WHERE insertion_method IS NULL OR insertion_method = 'paste';

UPDATE app_targets
SET insertion_method = 'safe_paste'
WHERE insertion_method = 'paste';

UPDATE user_preferences
SET typing_newline_mode = 'enter'
WHERE insertion_method = 'type'
  AND (typing_newline_mode IS NULL OR typing_newline_mode = '');

UPDATE app_targets
SET typing_newline_mode = 'enter'
WHERE insertion_method = 'type'
  AND (typing_newline_mode IS NULL OR typing_newline_mode = '');

UPDATE user_preferences
SET clipboard_exclude_history = 1
WHERE clipboard_exclude_history IS NULL;
