-- 用户备注：只给管理员看（见 schema.sql 里 users 的说明）。
ALTER TABLE users ADD COLUMN note TEXT NOT NULL DEFAULT '';
