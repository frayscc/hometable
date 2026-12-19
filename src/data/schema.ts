import { z } from 'zod'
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
const choices = z.object({
  nickname: z.string().trim().min(1).max(20),
  recipeIds: list.refine((a) => a.length > 0),
  note: z.string().max(5000),
})
export const selection = z.union([
  z.object({ rename: z.literal(true), nickname: choices.shape.nickname, expectedUpdatedAt: date }),
  choices.extend({ expectedUpdatedAt: date.nullable().optional() }),
])
const order = choices.extend({
  id,
  visitorId: id,
  feastId: id,
  updatedAt: date,
  recipeNames: z.record(id, label).optional(),
})
export const payload = z.object({
  revision: z.int().nonnegative(),
  kitchenName: z.string().trim().min(1).max(30).optional(),
  avatar: image.optional(),
  host: z.string().trim().min(1).max(20),
  categories: z.array(label),
  tags: z.array(label),
  recipes: z.array(recipe),
  feasts: z.array(feast),
  orderRevision: z.int().nonnegative().optional(),
  restoreOrders: z.array(order).optional(),
  overwrite: z.boolean().optional(),
})
export const changes = z.object({
  revision: z.int().nonnegative(),
  profile: payload
    .pick({ host: true, kitchenName: true, avatar: true, categories: true, tags: true })
    .optional(),
  recipes: z.array(recipe),
  feasts: z.array(feast),
  deleted: list,
})
export const favoritePatch = z.object({
  revision: z.int().nonnegative(),
  favorite: z.boolean(),
})
export const feastPatch = z.object({
  revision: z.int().nonnegative(),
  patch: z.object({
    finalMenu: z.record(id, z.int().positive().max(10000)).optional(),
    status: z.enum(['open', 'closed', 'ended']).optional(),
    deadline: date.optional(),
    token: z.uuid().optional(),
  }),
})
