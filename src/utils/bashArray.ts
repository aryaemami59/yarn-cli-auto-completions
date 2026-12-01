import { TAB } from '../constants.ts'

/**
 * Generates a bash array assignment string for use inside a bash function body.
 *
 * @param name - The bash variable name to assign to.
 * @param items - The items to populate the array with.
 * @returns A formatted bash array assignment with two-space indentation.
 *
 * @example <caption>Building a flags array</caption>
 *
 * ```ts
 * bashArray('flags', ['--json', '--exact'])
 * // '  flags=(\n    --json\n    --exact\n  )\n'
 * ```
 */
export const bashArray = (name: string, items: string[]) =>
  `${TAB}${name}=(\n${TAB}${TAB}${items.join(`\n${TAB}${TAB}`)}\n${TAB})\n`
