-- ============================================================
-- Migration 009 : Risk Event Code
-- Template: R-{YY}-{branch code}-{sequence per category}
-- ============================================================

USE `jxb_mr`;

ALTER TABLE `risk_register_events`
  ADD COLUMN `event_code` VARCHAR(30) NULL AFTER `sort_order`;

UPDATE `risk_register_events` e
JOIN `risk_register_categories` c ON c.id = e.category_row_id
JOIN `risk_registers` rr ON rr.id = c.risk_register_id
LEFT JOIN `branches` b ON b.id = rr.branch_id
JOIN (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY category_row_id ORDER BY sort_order, id) AS seq
  FROM `risk_register_events`
) n ON n.id = e.id
SET e.event_code = CONCAT(
  'R-',
  RIGHT(CAST(rr.year AS CHAR), 2),
  '-',
  COALESCE(b.code, '-'),
  '-',
  LPAD(n.seq, 3, '0')
);
