-- 入站可以拖动排序（订阅里的节点照这个顺序）：加 position，老入站按创建顺序排。
ALTER TABLE inbounds ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
UPDATE inbounds SET position = id;
