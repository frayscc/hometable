-- Poll and protect restores without treating a guest order as an owner edit.
ALTER TABLE kitchen ADD COLUMN order_revision INTEGER NOT NULL DEFAULT 0;
-- Existing orders only have IDs. Preserve the names still present at upgrade.
UPDATE orders SET data=json_set(data,'$.recipeNames',json((
  SELECT json_group_object(r.id,json_extract(r.data,'$.name'))
  FROM json_each(orders.data,'$.recipeIds') ids JOIN recipes r ON r.id=ids.value
))) WHERE json_type(data,'$.recipeNames') IS NULL;
CREATE TRIGGER order_added AFTER INSERT ON orders BEGIN
  UPDATE kitchen SET order_revision=order_revision+1 WHERE id=1;
END;
CREATE TRIGGER order_changed AFTER UPDATE ON orders BEGIN
  UPDATE kitchen SET order_revision=order_revision+1 WHERE id=1;
END;
CREATE TRIGGER order_removed AFTER DELETE ON orders BEGIN
  UPDATE kitchen SET order_revision=order_revision+1 WHERE id=1;
END;
