CREATE TABLE kitchen (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL CONSTRAINT revision_conflict CHECK(revision>=0),
 profile TEXT NOT NULL CHECK(json_valid(profile))
);
INSERT INTO kitchen VALUES (1,0,'{"host":"我的厨房","categories":["荤菜","素菜","海鲜","汤品","主食","凉菜","甜品","小吃","饮品"],"tags":[]}');
CREATE TABLE recipes (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE feasts (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE orders (
 id TEXT PRIMARY KEY,
 feast_id TEXT NOT NULL REFERENCES feasts(id),
 visitor TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)),
 updated TEXT NOT NULL,
 UNIQUE(feast_id,visitor)
);
CREATE INDEX recent_orders ON orders(updated DESC);
CREATE TABLE sessions (digest TEXT PRIMARY KEY,expires INTEGER NOT NULL);
CREATE TABLE login_limits (client TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
