import type { YarnCli } from '@yarnpkg/cli'
import { getCli } from '@yarnpkg/cli'
import { Configuration } from '@yarnpkg/core'
import { ppath } from '@yarnpkg/fslib'
import * as fs from 'node:fs/promises'
import { BASH_FILE, OUTPUT_DIRECTORY, TAB } from './constants.ts'
import { bashArray, clean, compgenLine, toFuncName } from './utils/index.ts'

/**
 * The parsed rc files (`.yarnrc.yml` by default) found in the current working
 * directory and each of its ancestors, ordered from the filesystem root down.
 */
const rcFiles = await Configuration.findRcFiles(ppath.cwd())

// console.dir(rcFiles, { depth: 2, getters: false, sorted: true })

/**
 * The rc file located directly in the current working directory, if any.
 */
const localRcFile = rcFiles.find(({ cwd }) => cwd === ppath.cwd())

// console.dir(localRcFile, { depth: 2, getters: false, sorted: true })

// console.dir(
//   await openWorkspace(
//     await Configuration.find(ppath.cwd(), null, {
//       useRc: true,
//       strict: true,
//       usePathCheck: null,
//     }),
//     ppath.cwd(),
//   ),
//   { depth: 2, getters: false, sorted: true },
// )

// console.dir(getDynamicLibs(), { depth: 2, getters: false, sorted: true })

/**
 * The Yarn CLI instance, used to extract command definitions.
 */
const cli = await getCli({ cwd: localRcFile?.cwd ?? ppath.cwd() })
console.dir(cli, { depth: 2, getters: false, sorted: true })

/**
 * All command definitions exposed by the Yarn CLI, sorted alphabetically
 * by their full path (e.g. `"yarn add"`, `"yarn config get"`).
 */
const definitions = cli
  .definitions({ colored: false })
  .sort((a, b) => a.path.localeCompare(b.path))

console.dir(
  definitions.map((e) => e.usage),
  { depth: 2, getters: false, sorted: true },
)

/**
 * A single command definition, as returned by
 * {@linkcode YarnCli.definitions | definitions()}.
 */
type Definition = ReturnType<YarnCli['definitions']>[number]

/**
 * An option of a {@linkcode Definition}, extended with the fields used to
 * build its completion entries.
 */
type Flags = Definition['options'][number] & {
  /**
   * The name this entry was generated from, with its first `-` removed (so
   * `-E` becomes `E`), or `undefined` when the option has a single name.
   */
  alias: string | undefined

  /**
   * The value of the flag. Currently always `true`.
   */
  value: boolean | string
}

/**
 * Metadata collected for a single node in the command tree.
 */
type CommandInfo = {
  /**
   * All flags (e.g. `--json`, `-E`) accepted by this command or any of its
   * definitions.
   */
  flags: Flags[]

  /**
   * The immediate child command names that appear under this node
   * (e.g. `"get"` and `"set"` under `"config"`).
   */
  subcommands: Set<string>
}

/**
 * A map from a command path (without the leading `"yarn"` word) to its
 * aggregated {@linkcode CommandInfo}.
 *
 * @example <caption>Looking up subcommands</caption>
 *
 * ```ts
 * commandMap.get('config get')?.subcommands // Set(0) {}
 * commandMap.get('config')?.subcommands // Set(3) { 'get', 'set', 'unset' }
 * ```
 */
const commandMap = new Map<string, CommandInfo>()

definitions.forEach((definition) => {
  /**
   * Path segments with the leading `"yarn"` word removed.
   */
  const parts = definition.path.split(' ').slice(1)

  if (parts.length === 0) {
    return
  }

  /**
   * The map key for this definition, e.g. `"config get"`.
   */
  const key = parts.join(' ')

  const withoutAliases = definition.options.filter(
    ({ nameSet }) => nameSet.length === 1,
  )

  const withAliases = definition.options.filter(
    ({ nameSet }) => nameSet.length > 1,
  )

  /**
   * The flags accepted by this definition, one entry per name in each
   * option's `nameSet`.
   */
  const flags = [
    ...new Set([
      ...withAliases.flatMap(
        ({ nameSet, preferredName, definition, required, description }) =>
          nameSet.map(
            (e) =>
              ({
                alias: e.replace('-', ''),
                definition,
                description,
                nameSet,
                preferredName: preferredName.replace('--', ''),
                required,
                value: true,
              }) as const satisfies Flags,
          ),
      ),
      ...withoutAliases.flatMap(
        ({ nameSet, definition, required, description }) =>
          nameSet.map(
            (e) =>
              ({
                alias: undefined,
                definition,
                description,
                nameSet,
                preferredName: e.replace('--', ''),
                required,
                value: true,
              }) as const satisfies Flags,
          ),
      ),
    ]),
  ]

  // Ensure this command's entry exists and merge in any new flags.
  const existing = commandMap.get(key)

  if (existing) {
    flags.forEach((flag) => {
      if (!existing.flags.includes(flag)) {
        existing.flags.push(flag)
      }
    })
  } else {
    commandMap.set(key, {
      flags,
      subcommands: new Set(),
    })
  }

  // Register each path segment as a subcommand of its parent so that
  // intermediate nodes (e.g. "config") are aware of their children.
  parts.slice(1).forEach((child, index) => {
    /**
     * The map key for the parent node at this depth.
     */
    const parentKey = parts.slice(0, index + 1).join(' ')

    if (!commandMap.has(parentKey)) {
      commandMap.set(parentKey, { flags: [], subcommands: new Set() })
    }

    const commandInfo = commandMap.get(parentKey)

    if (commandInfo) {
      commandInfo.subcommands.add(child)
    }
  })
})

/**
 * The top-level Yarn subcommands (e.g. `"add"`, `"install"`), one entry per
 * definition, derived from the first path segment after `"yarn"`.
 */
const topLevelCommands = [
  ...new Set(
    definitions
      // .map((definition) => definition.path.split(' ')[1])
      // .filter((cmd) => cmd != null)
      .map(
        ({ path, options }) =>
          ({
            alias: undefined,
            definition: options[0]?.definition ?? '',
            description: options[0]?.description ?? '',
            nameSet: [],
            preferredName: path.split(' ')[1] ?? '',
            required: false,
            value: true,
          }) as const satisfies Flags,
      )
      .filter(({ preferredName }) => !!preferredName),
  ),
]

/**
 * Builds the bash completion script: one completion function per
 * {@linkcode commandMap} entry, a dynamic `_yarn_workspace` function, the
 * top-level `_yarn` function, and the `_yarn_completion` dispatcher that is
 * registered for `yarn` and `y`.
 *
 * @returns The lines of the script, to be joined with newlines.
 */
const createLines = () => {
  /**
   * The lines that will be joined and written to the output bash script.
   * Pre-populated with the shebang and a blank line.
   */
  const lines: string[] = ['#!/usr/bin/env bash\n']

  // Generate one bash completion function per command-tree node.
  commandMap.forEach(({ flags, subcommands }, path) => {
    if (path === 'up') {
      // console.dir(flags, { depth: 2, getters: false, sorted: true })
    }
    // Skip 'workspace' - handled by a custom dynamic completion function below.
    if (path === 'workspace' || path.startsWith('workspace ')) {
      return
    }

    const funcName = toFuncName(path)
    const uniqueFlags = [
      ...new Set(
        flags.flatMap(({ alias, preferredName }) =>
          (
            [`--${preferredName}`, alias ? `-${alias}` : undefined] as const
          ).filter((e) => e != null),
        ),
      ),
    ]

    // Special case: `yarn set version` - add extra subcommands that aren't defined
    if (funcName === '_yarn_set_version') {
      subcommands.add('latest')
      subcommands.add('berry')
      subcommands.add('stable')
      subcommands.add('canary')
      subcommands.add('classic')
      subcommands.add('self')
    }

    const hasSubcommands = subcommands.size > 0
    const hasFlags = uniqueFlags.length > 0

    lines.push(`${funcName}() {`)

    if (hasSubcommands && hasFlags) {
      // Command has both subcommands and flags: complete subcommands by default,
      // flags when the current word starts with "-".
      lines.push(`${TAB}local -a subcommands flags\n`)
      lines.push(bashArray('subcommands', [...subcommands]))
      lines.push(bashArray('flags', uniqueFlags))
      lines.push(`${TAB}if [[ \${cur} == -* ]]; then`)
      lines.push(compgenLine('flags', `${TAB}${TAB}`))
      lines.push(`${TAB}else`)
      lines.push(compgenLine('subcommands', `${TAB}${TAB}`))
      lines.push(`${TAB}fi`)
    } else if (hasSubcommands) {
      // Command only has subcommands.
      lines.push(`${TAB}local -a subcommands\n`)
      lines.push(bashArray('subcommands', [...subcommands]))
      lines.push(compgenLine('subcommands'))
    } else {
      // Leaf command: complete flags only.
      lines.push(`${TAB}local -a flags\n`)
      lines.push(bashArray('flags', uniqueFlags))
      lines.push(compgenLine('flags'))
    }

    lines.push(`}\n`)
  })

  // Custom _yarn_workspace function: completes workspace names dynamically.
  // Uses `yarn workspaces list --json | json -ga` to parse workspace entries,
  // filtering out the root workspace (location === ".").
  lines.push(`_yarn_workspace() {`)
  lines.push(`${TAB}local json_output`)
  lines.push(`${TAB}local -a workspace_names\n`)
  lines.push(`${TAB}json_output=$(yarn workspaces list --json)\n`)
  lines.push(`${TAB}if [[ "\${cur}" == .* ]]; then`)
  lines.push(`${TAB}${TAB}mapfile -t workspace_names < <(`)
  lines.push(
    `${TAB}${TAB}${TAB}echo "\${json_output}" | json -ga -c 'this.location !== "."' -e 'this.location="./"+this.location' location`,
  )
  lines.push(`${TAB}${TAB})`)
  lines.push(`${TAB}else`)
  lines.push(`${TAB}${TAB}mapfile -t workspace_names < <(`)
  lines.push(
    `${TAB}${TAB}${TAB}echo "\${json_output}" | json -ga -c 'this.location !== "."' name`,
  )
  lines.push(`${TAB}${TAB})`)
  lines.push(`${TAB}fi`)
  lines.push(
    `${TAB}mapfile -t COMPREPLY < <(compgen -W "\${workspace_names[*]}" -- "\${cur}")`,
  )
  lines.push(`}\n`)

  // Top-level _yarn function - completes the first argument after "yarn".
  lines.push(`_yarn() {`)
  lines.push(`${TAB}local -a commands\n`)
  lines.push(
    bashArray('commands', [
      ...new Set(topLevelCommands.map(({ preferredName }) => preferredName)),
    ]),
  )
  lines.push(compgenLine('commands'))
  lines.push(`}\n`)

  // Dispatcher: walks $words (skipping flags) to build the target function name,
  // then calls it. Falls back to _yarn if no specific handler exists.
  //
  // Special case: `yarn workspace <name> <cmd...>` - words[2] is a dynamic
  // workspace name and must be skipped when routing the subsequent command.
  lines.push(`_yarn_completion() {`)
  lines.push(`${TAB}local cur prev`)
  lines.push(`${TAB}local -a words`)
  lines.push(`${TAB}local -i cword\n`)
  lines.push(
    `${TAB}_get_comp_words_by_ref -n : cur prev words cword || return 1\n`,
  )
  lines.push(`${TAB}local cmd="_yarn"`)
  lines.push(`${TAB}local -i index\n`)
  lines.push(
    `${TAB}if [[ "\${words[1]}" == "workspace" && \${cword} -gt 2 ]]; then`,
  )
  lines.push(
    `${TAB}${TAB}# Skip words[2] (the workspace name) and dispatch on the rest.`,
  )
  lines.push(`${TAB}${TAB}for ((index = 3; index < cword; index++)); do`)
  lines.push(`${TAB}${TAB}${TAB}if [[ "\${words[index]}" != -* ]]; then`)
  lines.push(`${TAB}${TAB}${TAB}${TAB}cmd="\${cmd}_\${words[index]}"`)
  lines.push(`${TAB}${TAB}${TAB}fi`)
  lines.push(`${TAB}${TAB}done`)
  lines.push(`${TAB}else`)
  lines.push(`${TAB}${TAB}for ((index = 1; index < cword; index++)); do`)
  lines.push(`${TAB}${TAB}${TAB}if [[ "\${words[index]}" != -* ]]; then`)
  lines.push(`${TAB}${TAB}${TAB}${TAB}cmd="\${cmd}_\${words[index]}"`)
  lines.push(`${TAB}${TAB}${TAB}fi`)
  lines.push(`${TAB}${TAB}done`)
  lines.push(`${TAB}fi\n`)
  lines.push(`${TAB}if declare -f "\${cmd}" >/dev/null 2>&1; then`)
  lines.push(`${TAB}${TAB}"\${cmd}"`)
  lines.push(`${TAB}else`)
  lines.push(`${TAB}${TAB}_yarn`)
  lines.push(`${TAB}fi`)
  lines.push(`}\n`)
  lines.push(`if type complete &>/dev/null; then`)
  lines.push(`${TAB}complete -o default -F _yarn_completion yarn`)
  lines.push(`${TAB}complete -o default -F _yarn_completion y`)
  lines.push(`fi\n`)

  return lines
}

/**
 * Cleans the output directory, recreates it, and writes the generated bash
 * completion script to {@linkcode BASH_FILE}.
 */
const main = async () => {
  await clean()

  await fs.mkdir(OUTPUT_DIRECTORY, { recursive: true })

  const lines = createLines()

  await fs.writeFile(BASH_FILE, lines.join('\n'), { encoding: 'utf-8' })
}

void main()
