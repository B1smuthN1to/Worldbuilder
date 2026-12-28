import type { SpindleAPI } from 'lumiverse-spindle-types'
import { register } from './service'

declare const spindle: SpindleAPI
register(spindle)
