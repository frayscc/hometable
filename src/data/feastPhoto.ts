import type { Feast, Recipe } from '../types'

// An automatic cover follows the current selection. Never persist a separate
// grant to a dish photo after that dish leaves the invitation.
export function feastPhoto(feast: Feast, recipes: Recipe[]) {
  if (feast.cover) return { src: feast.cover, versions: feast.versions }
  const photo = recipes.find((r) => r.id === feast.recipeIds[0])?.photos[0]
  return { src: photo?.url ?? '', versions: photo?.versions }
}
