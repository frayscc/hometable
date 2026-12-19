import type { Store } from '../types'

export function validLinks(store: Pick<Store, 'recipes' | 'feasts' | 'orders'>) {
  const recipes = new Set(store.recipes.map((r) => r.id))
  const feasts = new Set(store.feasts.map((f) => f.id))
  return (
    recipes.size === store.recipes.length &&
    feasts.size === store.feasts.length &&
    new Set(store.orders.map((o) => o.id)).size === store.orders.length &&
    new Set(store.orders.map((o) => o.feastId + ':' + o.visitorId)).size === store.orders.length &&
    store.feasts.every(
      (f) =>
        f.recipeIds.every((id) => recipes.has(id)) &&
        Object.keys(f.finalMenu).every((id) => recipes.has(id)),
    ) &&
    // An old order can legitimately reference a dish that was since deleted.
    store.orders.every((o) => feasts.has(o.feastId))
  )
}
