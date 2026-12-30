import { realpath } from "node:fs/promises"
import { Plugin } from "@opencode/plugin"
import { McpProject } from "./rpc.js"
import { readModes, writeModes } from "./storage.js"

const projects = new Map()

export default Plugin.define({
  id: "mcp-project",
  async setup(ctx) {
    const project = ctx.location.project
    const directory = await realpath(project.id === "global" ? ctx.location.directory : project.directory)
    let state = projects.get(directory)
    if (!state) {
      state = { ready: readModes(directory), reloads: new Set(), tail: Promise.resolve() }
      projects.set(directory, state)
    }
    const reload = () => ctx.mcp.reload()
    state.reloads.add(reload)
    const cleanup = () => {
      state.reloads.delete(reload)
      void state.tail.then(() => {
        if (!state.reloads.size && projects.get(directory) === state) projects.delete(directory)
      })
    }

    try {
      const saved = await state.ready
      state.modes ??= saved ?? new Map()
      let defaults = new Map()
      await ctx.mcp.transform((editor) => {
        defaults = new Map(editor.list().map(([name, config]) => [name, config.disabled !== true]))
        // Update existing entries only. OpenCode retains control of policy enforcement.
        for (const [name, mode] of state.modes) {
          if (defaults.has(name)) editor.update(name, (config) => { config.disabled = mode === "off" })
        }
      })

      const inventory = async () => {
        const { data } = await ctx.mcp.list()
        return new Map(data.map(({ name, status }) => [name, status.status]))
      }
      await ctx.rpc.register(McpProject, {
        list: async () => {
          const statuses = await inventory()
          return {
            project: directory,
            servers: Array.from(defaults, ([name, defaultOn]) => ({
              name, defaultOn, mode: state.modes.get(name) ?? "inherit",
              status: statuses.get(name) ?? "unavailable",
            })).sort((a, b) => a.name.localeCompare(b.name)),
          }
        },
        set: (input, rpc) => {
          const write = state.tail.then(async () => {
            const statuses = await inventory()
            if (!defaults.has(input.name) || !statuses.has(input.name)) {
              return rpc.error("unavailable", "This MCP server is unavailable in this project", {})
            }
            let next
            try {
              next = await readModes(directory) ?? new Map()
              if (input.mode === "inherit") next.delete(input.name)
              else next.set(input.name, input.mode)
              await writeModes(directory, next)
            } catch (error) {
              return rpc.error("storage", `Could not save MCP project settings: ${error.message}`, {})
            }
            state.modes = next
            await Promise.all(Array.from(state.reloads, (apply) => apply()))
            return {}
          })
          state.tail = write.catch(() => {})
          return write
        },
      })
      return cleanup
    } catch (error) {
      cleanup()
      throw error
    }
  },
})
