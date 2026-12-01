import { TAB } from '../constants.ts'

/**
 * Generates the `mapfile` line that populates `COMPREPLY` via `compgen`.
 *
 * @param varName - The bash array variable to draw completions from.
 * @param [indent=TAB] - Leading whitespace. Defaults to {@linkcode TAB} (two spaces).
 * @returns The formatted `mapfile`/`compgen` bash line.
 */
export const compgenLine = (varName: string, indent = TAB) =>
  `${indent}mapfile -t COMPREPLY < <(compgen -W "\${${varName}[*]}" -- "\${cur}")`
