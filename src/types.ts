export interface Framing {
  x: number
  y: number
  zoom: number
}
export interface Versions {
  thumb: string
  standard: string
  width: number
  plate: boolean
}
export interface Photo {
  versions?: Versions
  source?: string
  framing?: Framing
  id: string
  url: string
  position?: string
}
export interface Recipe {
  id: string
  name: string
  intro: string
  category: string
  tags: string[]
  photos: Photo[]
  ingredients: string
  method: string
  notes: string
  time: string
  difficulty: string
  published?: boolean
  favorite: boolean
  createdAt: string
}
export interface Feast {
  id: string
  name: string
  welcome: string
  date: string
  deadline: string
  versions?: Versions
  cover: string
  recipeIds: string[]
  max: number
  allowEdit: boolean
  token: string
  status: 'open' | 'closed' | 'ended'
  finalMenu: Record<string, number>
}
export interface Order {
  id: string
  feastId: string
  visitorId: string
  nickname: string
  recipeIds: string[]
  recipeNames?: Record<string, string>
  note: string
  updatedAt: string
}
export type Receipt = Pick<Order, 'nickname' | 'recipeIds' | 'recipeNames' | 'note' | 'updatedAt'>
export interface GuestState {
  visitorId: string
  nickname: string
  recipeIds: string[]
  note: string
  submitted: boolean
  receipt?: Receipt
}
export interface Store {
  version: number
  orderRevision?: number
  inviteVersion?: string
  recipes: Recipe[]
  feasts: Feast[]
  orders: Order[]
  categories: string[]
  tags: string[]
  avatar?: string
  kitchenName?: string
  host: string
  guests: Record<string, GuestState>
}
