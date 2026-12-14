-- Run once against scada_db before deploying the session timeout flow.
-- Existing logins must sign in again after this migration; new logins receive
-- a 30-minute session expiry.
SET @has_session_expires_at = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'session_expires_at'
);
SET @session_expires_at_ddl = IF(
  @has_session_expires_at = 0,
  'ALTER TABLE users ADD COLUMN session_expires_at DATETIME NULL AFTER session_token',
  'SELECT 1'
);
PREPARE session_expires_at_stmt FROM @session_expires_at_ddl;
EXECUTE session_expires_at_stmt;
DEALLOCATE PREPARE session_expires_at_stmt;
