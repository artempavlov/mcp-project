import { Plugin } from "@opencode/plugin"
import { McpProject } from "./rpc.js"

const projects = new Map()

export default Plugin.define({
  id: "mcp-project",
  async setup(ctx) {
    const project = ctx.location.project
    const key = `project/${project.id === "global" ? ctx.location.directory : project.id}`
    const label = project.id === "global" ? ctx.location.directory : project.canonical
    let state = projects.get(key)
    if (!state) {
      state = { ready: ctx.storage.get(key), reloads: new Set(), tail: Promise.resolve() }
      projects.set(key, state)
    }
    const reload = () => ctx.mcp.reload()
    state.reloads.add(reload)
    const cleanup = () => {
      state.reloads.delete(reload)
      if (!state.reloads.size && projects.get(key) === state) projects.delete(key)
    }

    try {
      const saved = await state.ready
      state.modes ??= new Map(Object.entries(saved ?? {}).filter(([, value]) => value === "on" || value === "off"))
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
            project: label,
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
            const next = new Map(state.modes)
            if (input.mode === "inherit") next.delete(input.name)
            else next.set(input.name, input.mode)
            if (next.size) await ctx.storage.set(key, Object.fromEntries(next))
            else await ctx.storage.remove(key)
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
