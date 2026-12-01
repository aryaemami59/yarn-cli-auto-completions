import * as path from 'node:path'

/**
 * The absolute path to the project root (the parent of the `src` directory).
 */
export const ROOT_DIRECTORY = path.join(import.meta.dirname, '..')

/**
 * The directory the generated completion script is written to: `dist` inside
 * {@linkcode ROOT_DIRECTORY}.
 */
export const OUTPUT_DIRECTORY = path.join(ROOT_DIRECTORY, 'dist')

/**
 * The absolute path of the generated bash completion script:
 * `completions-for-yarn.bash` inside {@linkcode OUTPUT_DIRECTORY}.
 */
export const BASH_FILE = path.join(
  OUTPUT_DIRECTORY,
  'completions-for-yarn.bash',
)

/**
 * One level of indentation (two spaces) in the generated bash script.
 */
export const TAB = '  '
