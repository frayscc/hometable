import { drizzle } from 'drizzle-orm/d1'
import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core'
import { desc, sql, eq, and } from 'drizzle-orm'
import { z } from 'zod'
import type { Feast, Order, Recipe, Store } from '../src/types'

export type Bindings = {
  DB: D1Database
  PHOTOS: R2Bucket
  ADMIN_PASSWORD?: string
  LOCAL_DEV?: string
  APP_ORIGIN?: string
}
type Profile = Pick<Store, 'kitchenName' | 'avatar' | 'host' | 'categories' | 'tags'>
const kitchen = sqliteTable('kitchen', {
  id: integer().primaryKey(),
  revision: integer().notNull(),
  profile: text({ mode: 'json' }).$type<Profile>().notNull(),
})
const recipes = sqliteTable('recipes', {
  id: text().primaryKey(),
  data: text({ mode: 'json' }).$type<Recipe>().notNull(),
})
const feasts = sqliteTable('feasts', {
  id: text().primaryKey(),
  token: text().notNull(),
  data: text({ mode: 'json' }).$type<Feast>().notNull(),
})
const orders = sqliteTable('orders', {
  id: text().primaryKey(),
  feastId: text('feast_id').notNull(),
  visitor: text().notNull(),
  updated: text().notNull(),
  data: text({ mode: 'json' }).$type<Order>().notNull(),
})
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const label = z.string().trim().min(1).max(100)
const list = z
  .array(id)
  .max(1000)
  .refine((a) => new Set(a).size === a.length)
const image = z
  .string()
  .regex(/^(?:\/api\/media\/[a-f0-9]{64}\.(?:jpeg|webp|png)|\/demo\/[0-9]+\.jpg)$/)
const date = z.iso.datetime({ offset: true })
const versions = z
  .object({
    thumb: image,
    standard: image,
    width: z.int().positive().max(1600),
    plate: z.boolean(),
  })
  .optional()
const photo = z.object({
  versions,
  id,
  url: image,
  source: image.optional(),
  position: z.string().max(40).optional(),
  framing: z
    .object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      zoom: z.number().positive().max(4),
    })
    .optional(),
})
const memo = z.string().max(80000)
const recipe = z.object({
  id,
  name: label,
  intro: memo,
  category: z.string().max(100),
  tags: z.array(label),
  photos: z.array(photo).max(60),
  ingredients: memo,
  method: memo,
  notes: memo,
  time: z.string().max(50),
  difficulty: z.string().max(50),
  published: z.boolean().optional(),
  favorite: z.boolean(),
  createdAt: date,
})
const feast = z.object({
  id,
  name: label,
  welcome: memo,
  date: z.union([date, z.literal('')]),
  deadline: date,
  versions,
  cover: z.union([image, z.literal('')]),
  recipeIds: list,
  max: z.int().min(0).max(1000),
  allowEdit: z.boolean(),
  token: z.uuid(),
  status: z.enum(['open', 'closed', 'ended']),
  finalMenu: z.record(id, z.int().positive().max(10000)),
})
export const selection = z.object({
  nickname: z.string().trim().min(1).max(20),
  recipeIds: list.refine((a) => a.length > 0),
  note: z.string().max(5000),
})
const order = selection.extend({ id, visitorId: id, feastId: id, updatedAt: date })
export const payload = z.object({
  revision: z.int().nonnegative(),
  kitchenName: z.string().trim().min(1).max(30).optional(),
  avatar: image.optional(),
  host: z.string().trim().min(1).max(20),
  categories: z.array(label),
  tags: z.array(label),
  recipes: z.array(recipe),
  feasts: z.array(feast),
  restoreOrders: z.array(order).optional(),
})

export async function snapshot(binding: D1Database) {
  const db = drizzle(binding)
  const [[head], dishes, events, history] = await db.batch([
    db.select().from(kitchen),
    db
      .select()
      .from(recipes)
      .orderBy(desc(sql`json_extract(data,'$.createdAt')`)),
    db
      .select()
      .from(feasts)
      .orderBy(desc(sql`rowid`)),
    db.select().from(orders).orderBy(desc(orders.updated)),
  ])
  return {
    ...head.profile,
    version: 1,
    revision: head.revision,
    recipes: dishes.map((r) => r.data),
    feasts: events.map((f) => f.data),
    orders: history.map((o) => o.data),
    guests: {},
  }
}

export async function save(binding: D1Database, input: z.infer<typeof payload>) {
  const { host, categories, tags, revision, restoreOrders } = input
  const current = await snapshot(binding)
  if (current.revision !== revision || (restoreOrders && revision !== 0)) return false
  const db = drizzle(binding)
  // Deliberately violate the revision CHECK on a stale write so D1 rolls back the entire batch.
  const guard = db.update(kitchen).set({
    profile: { kitchenName: input.kitchenName, host, avatar: input.avatar, categories, tags },
    revision: sql`CASE WHEN revision=${revision} THEN revision+1 ELSE -1 END`,
  })
  const next = new Map(input.recipes.map((r) => [r.id, r]))
  const old = new Map(current.recipes.map((r) => [r.id, r]))
  const previous = new Map(current.feasts.map((f) => [f.id, f]))
  if (
    next.size !== input.recipes.length ||
    new Set(input.feasts.map((f) => f.id)).size !== input.feasts.length ||
    current.feasts.some((f) => !input.feasts.some((n) => n.id === f.id))
  )
    return false
  const writes = []
  for (const id of old.keys())
    if (!next.has(id)) writes.push(db.delete(recipes).where(eq(recipes.id, id)))
  for (const [id, data] of next) {
    if (JSON.stringify(data) === JSON.stringify(old.get(id))) continue
    writes.push(
      db
        .insert(recipes)
        .values({ id, data })
        .onConflictDoUpdate({ target: recipes.id, set: { data } }),
    )
  }
  for (const data of [...input.feasts].reverse()) {
    const { id, token } = data
    data.recipeIds = data.recipeIds.filter((key) => next.has(key))
    for (const key of Object.keys(data.finalMenu)) if (!next.has(key)) delete data.finalMenu[key]
    if (JSON.stringify(data) === JSON.stringify(previous.get(id))) continue
    writes.push(
      db
        .insert(feasts)
        .values({ id, token, data })
        .onConflictDoUpdate({ target: feasts.id, set: { data, token } }),
    )
  }
  for (const data of restoreOrders ?? [])
    writes.push(
      db.insert(orders).values({
        id: data.id,
        feastId: data.feastId,
        visitor: data.visitorId,
        updated: data.updatedAt,
        data,
      }),
    )
  try {
    await db.batch([guard, ...writes])
  } catch (e) {
    if (String(e).includes('revision_conflict')) return false
    throw e
  }
  return true
}

export async function invitation(binding: D1Database, token: string, visitor: string) {
  const db = drizzle(binding)
  const [[head], [event], items, [mine]] = await db.batch([
    db.select().from(kitchen),
    db.select().from(feasts).where(eq(feasts.token, token)),
    db
      .select({ data: recipes.data })
      .from(recipes)
      .where(
        sql`${recipes.id} IN (SELECT value FROM feasts, json_each(feasts.data,'$.recipeIds') WHERE token=${token})`,
      ),
    db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.visitor, visitor),
          eq(orders.feastId, sql`(SELECT id FROM feasts WHERE token=${token})`),
        ),
      ),
  ])
  return { head, feast: event?.data, items: items.map((r) => r.data), mine: mine?.data }
}
export function active(f?: Feast) {
  return f?.status === 'open' && Date.parse(f.deadline) > Date.now()
}

export async function submit(
  binding: D1Database,
  token: string,
  visitor: string,
  input: z.infer<typeof selection>,
) {
  const { head, feast: f, items, mine } = await invitation(binding, token, visitor)
  if (
    !active(f) ||
    (!f.allowEdit && mine) ||
    (f.max && input.recipeIds.length > f.max) ||
    input.recipeIds.some((id) => !items.some((r) => r.id === id))
  )
    return false
  const data: Order = {
    ...input,
    id: mine?.id ?? crypto.randomUUID(),
    feastId: f.id,
    visitorId: visitor,
    updatedAt: new Date().toISOString(),
  }
  // Check deadline and owner revision in the same SQL statement as the write.
  const action = mine
    ? 'UPDATE orders SET data=?1, updated=?2 WHERE id=?3 AND updated=?4 AND'
    : 'INSERT OR IGNORE INTO orders(data,updated,id,visitor,feast_id) SELECT ?1,?2,?3,?4,?5 WHERE'
  const result = await binding
    .prepare(
      action +
        " EXISTS (SELECT 1 FROM kitchen,feasts WHERE feasts.id=?5 AND token=?6 AND revision=?7 AND julianday('now')<julianday(?8))",
    )
    .bind(
      JSON.stringify(data),
      data.updatedAt,
      data.id,
      mine?.updatedAt ?? visitor,
      f.id,
      token,
      head.revision,
      f.deadline,
    )
    .run()
  return result.meta.changes === 1
}
