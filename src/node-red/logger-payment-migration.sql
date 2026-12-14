-- Run once against scada_db before deploying the Cashfree logger payment flow.
-- Pending orders store the target expiry and the order type; the server calculates
-- amount_inr from the configured daily rate and account-owned logger validity.
CREATE TABLE IF NOT EXISTS logger_payment_orders (
  order_id VARCHAR(45) NOT NULL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  display_name VARCHAR(160) NOT NULL,
  solution_type VARCHAR(120) NOT NULL DEFAULT 'ongridrooftop',
  valid_until DATE NOT NULL,
  amount_inr DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status ENUM('PENDING','PAID','FAILED') NOT NULL DEFAULT 'PENDING',
  order_type ENUM('NEW','RENEWAL') NOT NULL DEFAULT 'NEW',
  payment_session_id VARCHAR(255) NULL,
  cashfree_order_id VARCHAR(100) NULL,
  cf_payment_id VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TIMESTAMP NULL,
  UNIQUE KEY uq_logger_payment_order_device_pending (order_id, device_id),
  KEY idx_logger_payment_user_status (user_id, status),
  KEY idx_logger_payment_device (device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Add the order type to an already-created payment table, compatible with MySQL
-- versions that do not support ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
SET @has_logger_order_type = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'logger_payment_orders'
    AND COLUMN_NAME = 'order_type'
);
SET @logger_order_type_ddl = IF(
  @has_logger_order_type = 0,
  'ALTER TABLE logger_payment_orders ADD COLUMN order_type ENUM(''NEW'',''RENEWAL'') NOT NULL DEFAULT ''NEW'' AFTER status',
  'SELECT 1'
);
PREPARE logger_order_type_stmt FROM @logger_order_type_ddl;
EXECUTE logger_order_type_stmt;
DEALLOCATE PREPARE logger_order_type_stmt;
