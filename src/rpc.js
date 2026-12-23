import { Rpc } from "@opencode/plugin/rpc"

const detailError = {
  type: "object",
  properties: { detail: { type: "string" } },
  required: ["detail"],
  additionalProperties: true,
}

const modelRefSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    modelID: { type: "string" },
  },
  required: ["providerID", "modelID"],
  additionalProperties: false,
}

const modelWithVariantSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    modelID: { type: "string" },
    variant: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
  required: ["providerID", "modelID", "variant"],
  additionalProperties: false,
}

const indicatorSchema = {
  type: "string",
  enum: ["panel", "composerPill", "windowBottom", "panelEnd", "tuiSidebar", "none"],
}

const favoritesSchema = {
  type: "array",
  maxItems: 500,
  items: { type: "string", minLength: 3, maxLength: 200 },
}

export const ProfileRpc = Rpc.define({
  id: "profile",
  methods: {
    list: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          profiles: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                label: { type: "string" },
                description: { type: "string" },
                order: { type: "number" },
                valid: { type: "boolean" },
                error: { type: "string" },
              },
              required: ["name", "label", "valid"],
              additionalProperties: false,
            },
          },
          current: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
        required: ["profiles", "current"],
        additionalProperties: false,
      },
      errors: {},
    },
    select: {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          profile: { type: "string" },
          changed: { type: "array", items: { type: "string" } },
        },
        required: ["ok", "profile", "changed"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        invalid_profile: detailError,
        unknown_agent: detailError,
        unknown_model: detailError,
        write_failed: detailError,
        conflict: detailError,
      },
    },
    revert: {
      input: {
        type: "object",
        properties: { id: { type: "string" } },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          restored: { type: "array", items: { type: "string" } },
          generation: { type: "string" },
        },
        required: ["ok", "restored"],
        additionalProperties: false,
      },
      errors: {
        no_backup: detailError,
        write_failed: detailError,
      },
    },
    "backups.list": {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          backups: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                createdAt: { type: "string" },
                profile: { type: "string" },
              },
              required: ["id", "createdAt"],
              additionalProperties: false,
            },
          },
        },
        required: ["backups"],
        additionalProperties: false,
      },
      errors: {},
    },
    "agents.list": {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          defaultModel: { anyOf: [modelRefSchema, { type: "null" }] },
          agents: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                source: { type: "string", enum: ["md", "config"] },
                model: { anyOf: [modelWithVariantSchema, { type: "null" }] },
                mode: { type: "string", enum: ["primary", "subagent", "all"] },
              },
              required: ["name", "source", "model"],
              additionalProperties: false,
            },
          },
        },
        required: ["defaultModel", "agents"],
        additionalProperties: false,
      },
      errors: {},
    },
    "providers.list": {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          providers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                models: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      label: { type: "string" },
                      variants: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
                      modalities: { type: "array", items: { type: "string" } },
                      contextWindow: { type: "number" },
                    },
                    required: ["id", "label", "variants"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["id", "name", "models"],
              additionalProperties: false,
            },
          },
        },
        required: ["providers"],
        additionalProperties: false,
      },
      errors: {},
    },
    preview: {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          model: { type: "string" },
          agent: {
            type: "object",
            additionalProperties: {
              type: "object",
              properties: {
                model: { type: "string" },
                reasoningEffort: { anyOf: [{ type: "string" }, { type: "null" }] },
              },
              required: ["model"],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          noop: { type: "boolean" },
          files: {
            type: "array",
            items: {
              type: "object",
              properties: {
                rel: { type: "string" },
                changes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      old: { type: "string" },
                      new: { type: "string" },
                    },
                    required: ["old", "new"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["rel", "changes"],
              additionalProperties: false,
            },
          },
          currentAfter: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
        required: ["ok", "noop", "files", "currentAfter"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        invalid_profile: detailError,
        unknown_agent: detailError,
        unknown_model: detailError,
        conflict: detailError,
        write_failed: detailError,
      },
    },
    apply: {
      input: {
        type: "object",
        properties: {
          model: { type: "string" },
          agent: {
            type: "object",
            additionalProperties: {
              type: "object",
              properties: {
                model: { type: "string" },
                reasoningEffort: { anyOf: [{ type: "string" }, { type: "null" }] },
              },
              required: ["model"],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          changed: { type: "array", items: { type: "string" } },
          current: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
        required: ["ok", "changed", "current"],
        additionalProperties: false,
      },
      errors: {
        invalid_profile: detailError,
        unknown_agent: detailError,
        unknown_model: detailError,
        conflict: detailError,
        write_failed: detailError,
      },
    },
    "profiles.save": {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          overwrite: { type: "boolean" },
        },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
        },
        required: ["ok", "name"],
        additionalProperties: false,
      },
      errors: {
        profile_exists: detailError,
        invalid_profile: detailError,
        unknown_agent: detailError,
        unknown_model: detailError,
        conflict: detailError,
        write_failed: detailError,
      },
    },
    "profiles.delete": {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
        },
        required: ["ok", "name"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        write_failed: detailError,
      },
    },
    "profiles.duplicate": {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          newName: { type: "string" },
        },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
        },
        required: ["ok", "name"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        profile_exists: detailError,
        invalid_profile: detailError,
        write_failed: detailError,
      },
    },
    "profiles.rename": {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          newName: { type: "string" },
        },
        required: ["name", "newName"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
        },
        required: ["ok", "name"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        profile_exists: detailError,
        invalid_profile: detailError,
        write_failed: detailError,
      },
    },
    "profiles.export": {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
          content: { type: "string" },
        },
        required: ["ok", "name", "content"],
        additionalProperties: false,
      },
      errors: {
        unknown_profile: detailError,
        write_failed: detailError,
      },
    },
    "profiles.import": {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          content: { type: "string" },
        },
        required: ["name", "content"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          name: { type: "string" },
        },
        required: ["ok", "name"],
        additionalProperties: false,
      },
      errors: {
        profile_exists: detailError,
        invalid_profile: detailError,
        unknown_agent: detailError,
        unknown_model: detailError,
        conflict: detailError,
        write_failed: detailError,
      },
    },
    "ui.get": {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          indicator: indicatorSchema,
          favorites: favoritesSchema,
        },
        required: ["indicator", "favorites"],
        additionalProperties: false,
      },
      errors: {},
    },
    "ui.set": {
      input: {
        type: "object",
        properties: {
          indicator: indicatorSchema,
          favorites: favoritesSchema,
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          indicator: indicatorSchema,
          favorites: favoritesSchema,
        },
        required: ["indicator", "favorites"],
        additionalProperties: false,
      },
      errors: {
        write_failed: detailError,
        invalid_indicator: detailError,
        invalid_favorites: detailError,
      },
    },
  },
  events: {
    changed: {
      schema: {
        type: "object",
        properties: {
          reason: { type: "string", enum: ["profile", "agents.name", "ui", "backup"] },
        },
        required: ["reason"],
        additionalProperties: false,
      },
    },
  },
})