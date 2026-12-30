import { Rpc } from "@opencode/plugin/rpc"

const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const string = { type: "string" }
const mode = { enum: ["inherit", "on", "off"] }
const server = object({ name: string, mode, defaultOn: { type: "boolean" }, status: string })

export const McpProject = Rpc.define({
  id: "mcp-project",
  methods: {
    list: { input: object({}), output: object({ project: string, servers: { type: "array", items: server } }) },
    set: {
      input: object({ name: string, mode }),
      output: object({}),
      errors: { unavailable: object({}), storage: object({}) },
    },
  },
  events: {},
})
