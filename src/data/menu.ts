import type { Recipe, Store } from '../types'
export function publicMenu(
  profile: Pick<Store, 'kitchenName' | 'host' | 'avatar'>,
  recipes: Recipe[],
) {
  return {
    host: profile.host,
    kitchenName: profile.kitchenName,
    avatar: profile.avatar,
    dishes: recipes
      .filter((r) => r.published === true)
      .map(({ id, name, category, intro, photos }) => ({
        id,
        name,
        category,
        intro,
        cover: photos[0]?.url,
        versions: photos[0]?.versions,
        position: photos[0]?.position,
      })),
  }
}
export type Menu = ReturnType<typeof publicMenu>
