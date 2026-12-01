/**
 * Converts a space-separated command path into a valid bash function name.
 *
 * @param path - The command path relative to `yarn`, e.g. `"config get"`.
 * @returns The bash function name, e.g. `"_yarn_config_get"`. When `path` is empty the root completion function `"_yarn"` is returned.
 *
 * @example <caption>Converting command paths</caption>
 *
 * ```ts
 * toFuncName('config get') // '_yarn_config_get'
 * toFuncName('') // '_yarn'
 * ```
 */
export const toFuncName = (path: string) =>
  path ? `_yarn_${path.replaceAll(/ /g, '_')}` : '_yarn'
