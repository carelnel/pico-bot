import type { ClassValue } from 'clsx'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** A plain copy of settings to edit (structuredClone can't copy Vue's reactive objects). */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
