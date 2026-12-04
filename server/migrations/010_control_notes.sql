-- ============================================================
-- Migration 010 : Keterangan Existing Control
-- ============================================================
-- Menambahkan kolom keterangan/deskripsi pengendalian yang ada
-- pada assessment Existing Control di level Risk Event.

USE `jxb_mr`;

ALTER TABLE `risk_register_events`
  ADD COLUMN `control_notes` TEXT NULL AFTER `control_implementation_pct`;
