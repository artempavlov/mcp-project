import { Plugin } from "@opencode/plugin/tui"
import { createSignal, For, onCleanup } from "solid-js"
import { McpProject } from "./rpc.js"

const statuses: Record<string, string> = {
  pending: "Connecting",
  failed: "Connection failed", needs_auth: "Sign-in required", unavailable: "Unavailable",
}

const isOn = (server: { mode: string; defaultOn: boolean }) =>
  server.mode === "inherit" ? server.defaultOn : server.mode === "on"

type Server = { name: string; mode: string; defaultOn: boolean; status: string }
const visibleRows = 10

export default Plugin.define({
  id: "mcp-project",
  setup(ctx) {
    let busy = false
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: "mcp-project.open",
        title: "Project MCP servers",
        palette: true,
        slash: { name: "mcp-project" },
        async run() {
          if (busy) return
          busy = true
          try {
            const route = ctx.ui.router.current()
            const session = route.type === "session" ? ctx.data.session.get(route.sessionID) : undefined
            const location = session?.location ?? ctx.location ?? ctx.data.location.default()
            const rpc = ctx.client.rpc(McpProject)
            const initial = await rpc.list({}, { location })
            if (!initial.servers.length) {
              await ctx.ui.dialog.alert({ title: "Project MCP servers", message: "No configured MCP servers are available." })
              return
            }

            function Menu() {
              const [servers, setServers] = createSignal<Server[]>(initial.servers)
              const [selected, setSelected] = createSignal(0)
              const [offset, setOffset] = createSignal(0)
              const [saving, setSaving] = createSignal<string>()
              const [error, setError] = createSignal("")
              let mounted = true
              onCleanup(() => { mounted = false })

              const select = (index: number) => {
                const next = Math.max(0, Math.min(index, servers().length - 1))
                setSelected(next)
                setOffset((start) => Math.min(next, Math.max(next - visibleRows + 1, start)))
              }

              const change = async (reset = false) => {
                if (saving()) return
                const server = servers()[selected()]
                if (!server || server.status === "unavailable") return
                const mode = reset ? "inherit" : isOn(server) ? "off" : "on"
                if (mode === server.mode) return
                setError("")
                setSaving(server.name)
                try {
                  await rpc.set({ name: server.name, mode }, { location })
                  if (!mounted) return
                  const currentName = servers()[selected()]?.name
                  const { servers: next } = await rpc.list({}, { location })
                  if (!mounted) return
                  setServers(next)
                  const index = next.findIndex((item) => item.name === currentName)
                  select(index < 0 ? selected() : index)
                } catch (cause) {
                  if (mounted) setError(cause instanceof Error ? cause.message : "Could not save the selection")
                } finally {
                  if (mounted) setSaving(undefined)
                }
              }

              ctx.keymap.layer(() => ({
                mode: "global",
                priority: 100,
                commands: [
                  { bind: "up", run: () => select(selected() - 1) },
                  { bind: "down", run: () => select(selected() + 1) },
                  { bind: "space", run: () => change() },
                  { bind: "return", run: () => change() },
                  { bind: "ctrl+r", run: () => change(true) },
                ],
              }))

              return (
                <box flexDirection="column" paddingLeft={2} paddingRight={2} paddingBottom={1} gap={1}>
                  <text fg={ctx.theme.text.base}>MCP servers · {ctx.ui.format.path(initial.project)}</text>
                  <box flexDirection="column">
                    <For each={servers().slice(offset(), offset() + visibleRows)}>{(server, i) => (
                      <text fg={i() + offset() === selected() ? ctx.theme.text.base : ctx.theme.text.muted}>
                        {i() + offset() === selected() ? "› " : "  "}
                        {server.status === "unavailable" ? "⚪" : isOn(server) ? "🟢" : "🔴"} {server.name}
                        {statuses[server.status] ? ` · ${statuses[server.status]}` : ""}
                      </text>
                    )}</For>
                  </box>
                  <text fg={ctx.theme.text.muted}>↑↓ Select · Space Toggle · Ctrl+R Use config default · Esc Close</text>
                  <text fg={error() ? ctx.theme.text.base : ctx.theme.text.muted}>
                    {error() || (saving() ? `Saving ${saving()}…` : `${servers().length ? selected() + 1 : 0} / ${servers().length}`)}
                  </text>
                </box>
              )
            }

            await new Promise<void>((close) => {
              ctx.ui.dialog.show(() => <Menu />, () => close())
              ctx.ui.dialog.set({ size: "large" })
            })
          } catch (error) {
            ctx.ui.toast.show({ message: error instanceof Error ? error.message : "Could not open MCP settings", variant: "error" })
          } finally {
            busy = false
          }
        },
      }],
    }))
  },
})
