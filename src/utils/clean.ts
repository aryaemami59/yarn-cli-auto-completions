import * as fs from 'node:fs/promises'
import { styleText } from 'node:util'
import { OUTPUT_DIRECTORY } from '../constants.ts'

/**
 * Logs and then deletes {@linkcode OUTPUT_DIRECTORY} along with its contents.
 * Does nothing if the directory does not exist.
 *
 * @returns A {@linkcode Promise | promise} that resolves once the directory has been removed.
 */
export const clean = async (): Promise<void> => {
  console.info(
    `\ndeleting ${styleText(
      ['yellowBright', 'underline', 'bold'],
      OUTPUT_DIRECTORY,
    )}\n`,
  )

  await fs.rm(OUTPUT_DIRECTORY, {
    force: true,
    recursive: true,
  })
}
