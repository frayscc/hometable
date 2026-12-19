// Keep the private query and scroll position in this tab only. The two display
// preferences contain no recipe names and can follow the browser between visits.
const key = 'ht.recipes.browse'
const defaults = { q: '', cat: '全部', tag: '', favorite: false, top: 0 }
let memory = defaults

export function clearRecipeBrowse() {
  memory = defaults
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* Private browsing. */
  }
}

export function readRecipeBrowse(categories: string[], tags: string[]) {
  let filters = memory
  let preferences = { view: 'grid', sort: 'recent' }
  try {
    filters = JSON.parse(sessionStorage.getItem(key) || 'null') ?? memory
    preferences = JSON.parse(localStorage.getItem('ht.recipes.display') || 'null') ?? preferences
  } catch {
    /* Damaged or disabled storage leaves the defaults intact. */
  }
  return {
    cat: categories.includes(filters.cat) ? filters.cat : '全部',
    tag: tags.includes(filters.tag) ? filters.tag : '',
    q: typeof filters.q === 'string' ? filters.q : '',
    favorite: filters.favorite === true,
    top: Number.isFinite(filters.top) ? Math.max(0, filters.top) : 0,
    view: preferences.view === 'list' ? 'list' : 'grid',
    sort: preferences.sort === 'name' ? 'name' : 'recent',
  }
}

export function saveRecipeBrowse({ view, sort, ...filters }: ReturnType<typeof readRecipeBrowse>) {
  memory = filters
  try {
    sessionStorage.setItem(key, JSON.stringify(filters))
    localStorage.setItem('ht.recipes.display', JSON.stringify({ view, sort }))
  } catch {
    /* Navigation still works in memory. */
  }
}
