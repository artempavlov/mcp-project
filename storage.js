import { randomUUID } from "node:crypto"
import { lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

const filename = "mcp-project.json"

async function settingsDirectory(projectDirectory, create = false) {
  const directory = join(projectDirectory, ".opencode")
  if (create) await mkdir(directory, { recursive: true })
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`${directory} must be a directory, not a symbolic link`)
  }
  return directory
}

export async function readModes(projectDirectory) {
  let file
  let text
  try {
    file = join(await settingsDirectory(projectDirectory), filename)
    if (!(await lstat(file)).isFile()) throw new Error(`${file} must be a regular file`)
    text = await readFile(file, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return undefined
    throw error
  }

  try {
    const saved = JSON.parse(text)
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
      throw new Error('Expected an object mapping server names to "on" or "off"')
    }
    const entries = Object.entries(saved)
    for (const [name, mode] of entries) {
      if (mode !== "on" && mode !== "off") throw new Error(`Invalid mode for ${name}: expected "on" or "off"`)
    }
    return new Map(entries)
  } catch (error) {
    throw new Error(`Invalid MCP project settings in ${file}: ${error.message}`, { cause: error })
  }
}

export async function writeModes(projectDirectory, modes) {
  const directory = await settingsDirectory(projectDirectory, true)
  const file = join(directory, filename)
  const pending = join(directory, `.${filename}.${randomUUID()}`)
  const json = JSON.stringify(Object.fromEntries(modes), null, 2)

  // Keep the previous settings intact until the replacement file is complete.
  try {
    await writeFile(pending, `${json}\n`, { flag: "wx", mode: 0o600 })
    await rename(pending, file)
  } finally {
    await unlink(pending).catch((error) => {
      if (error.code !== "ENOENT") throw error
    })
  }
}
