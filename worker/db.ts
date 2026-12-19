import { validLinks } from '../src/data/restoreValidation'
import { drizzle } from 'drizzle-orm/d1'
import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core'
import { desc, sql, eq, and } from 'drizzle-orm'
import type { z } from 'zod'
import type { Feast, Order, Recipe, Store } from '../src/types'

export type Bindings = {
  equalBytes?: (a: Uint8Array, b: Uint8Array) => boolean
  storageStatus?: () => Promise<{ freeBytes: number; photoBytes: number }>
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
  orderRevision: integer('order_revision').notNull(),
  mediaEpoch: integer('media_epoch').notNull(),
  mediaSecret: text('media_secret').notNull(),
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
import { payload, changes, favoritePatch, feastPatch, selection } from '../src/data/schema'
export { payload, changes, favoritePatch, feastPatch, selection }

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
    orderRevision: head.orderRevision,
    recipes: dishes.map((r) => r.data),
    feasts: events.map((f) => f.data),
    orders: history.map((o) => o.data),
    guests: {},
  }
}

const restorePoint = sqliteTable('restore_point', {
  kind: text().notNull(),
  data: text().notNull(),
})

export async function previousKitchen(binding: D1Database): Promise<Store | null> {
  const { results } = await binding
    .prepare('SELECT kind,data FROM restore_point ORDER BY seq')
    .all<{ kind: string; data: string }>()
  const profile = results.find((x) => x.kind === 'profile')
  if (!profile) return null
  const rows = (kind: string) =>
    results.filter((x) => x.kind === kind).map((x) => JSON.parse(x.data))
  return {
    ...JSON.parse(profile.data),
    version: 1,
    recipes: rows('recipe'),
    feasts: rows('feast'),
    orders: rows('order'),
    guests: {},
  }
}

// Read only touched entities on the ordinary save path. Deletions also need
// the complete set of feasts to prune their menu references.
export async function patchKitchen(binding: D1Database, delta: z.infer<typeof changes>) {
  const { revision, profile, recipes: modified, feasts: events, deleted } = delta
  if (deleted.length) {
    const current = await snapshot(binding)
    const removed = new Set(deleted)
    const merge = <T extends { id: string }>(rows: T[], updates: T[]) => {
      const ids = new Set(updates.map((r) => r.id))
      return [...updates, ...rows.filter((r) => !ids.has(r.id))]
    }
    if (modified.some((r) => removed.has(r.id))) return false
    return save(
      binding,
      {
        ...current,
        ...profile,
        avatar: profile ? profile.avatar : current.avatar,
        kitchenName: profile ? profile.kitchenName : current.kitchenName,
        revision,
        recipes: merge(
          current.recipes.filter((r) => !removed.has(r.id)),
          modified,
        ),
        feasts: merge(current.feasts, events),
      },
      current,
    )
  }
  const db = drizzle(binding)
  const recipeKeys = JSON.stringify(modified.map((r) => r.id))
  const feastKeys = JSON.stringify(events.map((f) => f.id))
  const [[head], oldRecipes, oldFeasts] = await db.batch([
    db.select().from(kitchen),
    db
      .select({ data: recipes.data })
      .from(recipes)
      .where(sql`id IN (SELECT value FROM json_each(${recipeKeys}))`),
    db
      .select({ data: feasts.data })
      .from(feasts)
      .where(sql`id IN (SELECT value FROM json_each(${feastKeys}))`),
  ])
  if (!head || head.revision !== revision) return false
  const refs = new Set(events.flatMap((f) => [...f.recipeIds, ...Object.keys(f.finalMenu)]))
  const known = new Set(modified.map((r) => r.id))
  if (refs.size) {
    const rows = await binding
      .prepare('SELECT id FROM recipes WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify([...refs]))
      .all<{ id: string }>()
    for (const row of rows.results) known.add(row.id)
    if ([...refs].some((key) => !known.has(key))) return false
  }
  return save(
    binding,
    { ...(profile ?? head.profile), revision, recipes: modified, feasts: events },
    {
      ...head.profile,
      revision,
      orderRevision: head.orderRevision,
      recipes: oldRecipes.map((r) => r.data),
      feasts: oldFeasts.map((f) => f.data),
    },
    known,
  )
}

type Current = Profile & {
  revision: number
  orderRevision: number
  recipes: Recipe[]
  feasts: Feast[]
}
export async function save(
  binding: D1Database,
  input: z.infer<typeof payload>,
  current: Current | undefined = undefined,
  known?: Set<string>,
) {
  const { host, categories, tags, revision, restoreOrders, overwrite } = input
  current ??= await snapshot(binding)
  if (
    current.revision !== revision ||
    (overwrite && (!restoreOrders || input.orderRevision !== current.orderRevision))
  )
    return false
  if (restoreOrders && !validLinks({ ...input, orders: restoreOrders })) return false
  if (
    restoreOrders &&
    !overwrite &&
    (current.revision !== 0 || current.recipes.length || current.feasts.length)
  ) {
    return false
  }
  const db = drizzle(binding)
  const next = new Map(input.recipes.map((r) => [r.id, r]))
  const old = new Map(current.recipes.map((r) => [r.id, r]))
  const previous = new Map(current.feasts.map((f) => [f.id, f]))
  if (
    next.size !== input.recipes.length ||
    new Set(input.feasts.map((f) => f.id)).size !== input.feasts.length ||
    (!overwrite && current.feasts.some((f) => !input.feasts.some((n) => n.id === f.id)))
  )
    return false
  let publicMediaChanged = Boolean(overwrite) || (input.avatar ?? '') !== (current.avatar ?? '')
  if (!publicMediaChanged) {
    for (const [id, r] of next) {
      const prev = old.get(id)
      if (Boolean(r.published) !== Boolean(prev?.published)) {
        publicMediaChanged = true
        break
      }
      if (
        r.published &&
        JSON.stringify(r.photos[0] ?? null) !== JSON.stringify(prev?.photos[0] ?? null)
      ) {
        publicMediaChanged = true
        break
      }
    }
  }
  if (!publicMediaChanged) {
    for (const [id, prev] of old) {
      if (prev.published && !next.has(id)) {
        publicMediaChanged = true
        break
      }
    }
  }
  // Deliberately violate the revision CHECK on a stale write so D1 rolls back the entire batch.
  const condition = overwrite
    ? sql`revision=${revision} AND order_revision=${input.orderRevision}`
    : sql`revision=${revision}`
  const guard = db.update(kitchen).set({
    profile: { kitchenName: input.kitchenName, host, avatar: input.avatar, categories, tags },
    revision: sql`CASE WHEN ${condition} THEN revision+1 ELSE -1 END`,
    ...(publicMediaChanged ? { mediaEpoch: sql`media_epoch + 1` } : {}),
  })
  const writes = []
  if (overwrite) {
    // Capture the old profile before the guard updates it. All statements,
    // including replacing the previous snapshot, roll back on conflict.
    writes.push(db.delete(orders), db.delete(feasts), db.delete(recipes))
  } else {
    for (const id of old.keys())
      if (!next.has(id)) writes.push(db.delete(recipes).where(eq(recipes.id, id)))
  }
  for (const [id, data] of next) {
    if (!overwrite && JSON.stringify(data) === JSON.stringify(old.get(id))) continue
    writes.push(
      overwrite
        ? db.insert(recipes).values({ id, data })
        : db
            .insert(recipes)
            .values({ id, data })
            .onConflictDoUpdate({ target: recipes.id, set: { data } }),
    )
  }
  const feastIds = new Set(input.feasts.map((f) => f.id))
  for (const data of [...input.feasts].reverse()) {
    const { id, token } = data
    data.recipeIds = data.recipeIds.filter((key) => (known ?? next).has(key))
    for (const key of Object.keys(data.finalMenu))
      if (!(known ?? next).has(key)) delete data.finalMenu[key]
    if (!overwrite && JSON.stringify(data) === JSON.stringify(previous.get(id))) continue
    writes.push(
      overwrite
        ? db.insert(feasts).values({ id, token, data })
        : db
            .insert(feasts)
            .values({ id, token, data })
            .onConflictDoUpdate({ target: feasts.id, set: { data, token } }),
    )
  }
  for (const data of restoreOrders ?? []) {
    if (!feastIds.has(data.feastId)) return false
    data.recipeNames ??= Object.fromEntries(
      data.recipeIds.filter((id) => next.has(id)).map((id) => [id, next.get(id)!.name]),
    )
    writes.push(
      db.insert(orders).values({
        id: data.id,
        feastId: data.feastId,
        visitor: data.visitorId,
        updated: data.updatedAt,
        data,
      }),
    )
  }
  try {
    if (overwrite) {
      await db.batch([
        db.delete(restorePoint),
        db.insert(restorePoint).select(sql`SELECT 'profile',profile FROM kitchen WHERE id=1`),
        db
          .insert(restorePoint)
          .select(
            sql`SELECT 'recipe',data FROM recipes ORDER BY json_extract(data,'$.createdAt') DESC`,
          ),
        db
          .insert(restorePoint)
          .select(sql`SELECT 'feast',json_set(data,'$.token','') FROM feasts ORDER BY rowid DESC`),
        db.insert(restorePoint).select(sql`SELECT 'order',data FROM orders ORDER BY updated DESC`),
        guard,
        ...writes,
      ])
    } else await db.batch([guard, ...writes])
  } catch (e) {
    if (String(e).includes('revision_conflict')) return false
    throw e
  }
  return true
}

export async function patchRecipeFavorite(
  binding: D1Database,
  recipeId: string,
  input: z.infer<typeof favoritePatch>,
) {
  const db = drizzle(binding)
  const [[head], [row]] = await db.batch([
    db.select().from(kitchen),
    db.select().from(recipes).where(eq(recipes.id, recipeId)),
  ])
  if (head.revision !== input.revision) return { status: 409 as const }
  if (!row) return { status: 404 as const }
  const updated: Recipe = { ...row.data, favorite: input.favorite }
  const guard = db.update(kitchen).set({
    revision: sql`CASE WHEN revision=${input.revision} AND EXISTS(SELECT 1 FROM recipes WHERE id=${recipeId}) THEN revision+1 ELSE -1 END`,
  })
  try {
    await db.batch([
      guard,
      db.update(recipes).set({ data: updated }).where(eq(recipes.id, recipeId)),
    ])
  } catch (e) {
    if (String(e).includes('revision_conflict')) {
      const [[afterHead], [afterRow]] = await db.batch([
        db.select().from(kitchen),
        db.select().from(recipes).where(eq(recipes.id, recipeId)),
      ])
      if (afterHead.revision === input.revision && !afterRow) return { status: 404 as const }
      return { status: 409 as const }
    }
    throw e
  }
  return { status: 200 as const, revision: input.revision + 1 }
}

export async function patchFeast(
  binding: D1Database,
  feastId: string,
  input: z.infer<typeof feastPatch>,
) {
  const db = drizzle(binding)
  const [[head], [row]] = await db.batch([
    db.select().from(kitchen),
    db.select().from(feasts).where(eq(feasts.id, feastId)),
  ])
  if (head.revision !== input.revision) return { status: 409 as const }
  if (!row) return { status: 404 as const }
  const p = input.patch
  if (p.finalMenu) {
    const ids = Object.keys(p.finalMenu)
    const count = await binding
      .prepare('SELECT count(*) AS n FROM recipes WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(ids))
      .first<number>('n')
    if (count !== ids.length) return { status: 409 as const }
  }
  const updated: Feast = {
    ...row.data,
    ...(p.finalMenu !== undefined ? { finalMenu: p.finalMenu } : {}),
    ...(p.status !== undefined ? { status: p.status } : {}),
    ...(p.deadline !== undefined ? { deadline: p.deadline } : {}),
    ...(p.token !== undefined ? { token: p.token } : {}),
  }
  const guard = db.update(kitchen).set({
    revision: sql`CASE WHEN revision=${input.revision} AND EXISTS(SELECT 1 FROM feasts WHERE id=${feastId}) THEN revision+1 ELSE -1 END`,
  })
  try {
    await db.batch([
      guard,
      db.update(feasts).set({ token: updated.token, data: updated }).where(eq(feasts.id, feastId)),
    ])
  } catch (e) {
    if (String(e).includes('revision_conflict')) {
      const [[afterHead], [afterRow]] = await db.batch([
        db.select().from(kitchen),
        db.select().from(feasts).where(eq(feasts.id, feastId)),
      ])
      if (afterHead.revision === input.revision && !afterRow) return { status: 404 as const }
      return { status: 409 as const }
    }
    throw e
  }
  return { status: 200 as const, revision: input.revision + 1, feast: updated }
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
    (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== (mine?.updatedAt ?? null))
  )
    return false
  const names = new Map(items.map((r) => [r.id, r.name]))
  if ('rename' in input && !mine) return false
  if (
    !('rename' in input) &&
    ((f.max && input.recipeIds.length > f.max) || input.recipeIds.some((id) => !names.has(id)))
  )
    return false
  // Keep the receipt immutable when editing only a nickname.
  const { recipeIds, recipeNames, note } =
    'rename' in input
      ? mine!
      : {
          ...input,
          recipeNames: Object.fromEntries(input.recipeIds.map((id) => [id, names.get(id)!])),
        }
  const data: Order = {
    nickname: input.nickname,
    recipeIds,
    recipeNames,
    note,
    id: mine?.id ?? crypto.randomUUID(),
    feastId: f.id,
    visitorId: visitor,
    updatedAt: new Date(
      Math.max(Date.now(), mine ? Date.parse(mine.updatedAt) + 1 : 0),
    ).toISOString(),
  }
  // The kitchen revision protects menu membership, names, limits and edit policy.
  // Recheck the clock even if no owner has changed the invitation.
  const action = mine
    ? 'UPDATE orders SET data=?1, updated=?2 WHERE id=?3 AND updated=?4 AND'
    : 'INSERT OR IGNORE INTO orders(data,updated,id,visitor,feast_id) SELECT ?1,?2,?3,?4,?5 WHERE'
  const result = await binding
    .prepare(
      action +
        " EXISTS (SELECT 1 FROM feasts JOIN kitchen ON kitchen.id=1 WHERE feasts.id=?5 AND token=?6 AND kitchen.revision=?7 AND json_extract(feasts.data,'$.status')='open' AND julianday('now')<julianday(json_extract(feasts.data,'$.deadline'))) RETURNING id",
    )
    .bind(
      JSON.stringify(data),
      data.updatedAt,
      data.id,
      mine?.updatedAt ?? visitor,
      f.id,
      token,
      head.revision,
    )
    .first()
  return result ? data : false
}
