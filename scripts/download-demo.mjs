import fs from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
const data = JSON.parse(
  execFileSync('curl', [
    '-L',
    '--retry',
    '3',
    '--max-time',
    '30',
    '-s',
    'https://www.themealdb.com/api/json/v1/1/filter.php?a=Chinese',
  ]).toString(),
)
const chosen = [
  '52945',
  '52949',
  '52947',
  '52946',
  '52955',
  '52956',
  '52948',
  '52953',
  '53372',
  '53378',
  '53374',
  '53371',
  '53369',
  '53375',
  '53367',
  '52950',
  '52952',
  '53377',
  '52954',
  '52951',
  '53373',
  '53370',
  '53365',
]
const sources = []
for (const id of chosen) {
  const m = data.meals.find((m) => m.idMeal === id)
  sources.push({
    file: `${id}.jpg`,
    title: m.strMeal,
    url: m.strMealThumb,
    source: `https://www.themealdb.com/meal/${id}`,
    usage: 'TheMealDB developer test data; prototype only; remove before production',
  })
}
await fs.writeFile('public/demo/sources.json', JSON.stringify(sources, null, 2))
