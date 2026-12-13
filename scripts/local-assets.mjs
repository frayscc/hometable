import { cpSync } from 'node:fs'
cpSync('public/demo', 'dist/demo', { recursive: true })
