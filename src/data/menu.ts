import type { Recipe, Store } from '../types'
export function publicMenu(profile: Pick<Store, 'host' | 'avatar'>, recipes: Recipe[]) {
  return {
    host: profile.host,
    avatar: profile.avatar,
    dishes: recipes
      .filter((r) => r.published === true)
      .map(({ id, name, category, intro, photos }) => ({
        id,
        name,
        category,
        intro,
        cover: photos[0]?.url,
        position: photos[0]?.position,
      })),
  }
}
export type Menu = ReturnType<typeof publicMenu>
