import os from "node:os"
import path from "node:path"
import { Plugin } from "@opencode/plugin"
import { ProfileRpc } from "./rpc.js"
import { createProfileOps } from "./ops.js"

const CONFIG_DIR = process.env.XDG_CONFIG_HOME?.trim()
  ? path.join(process.env.XDG_CONFIG_HOME.trim(), "opencode")
  : path.join(os.homedir(), ".config", "opencode")

export default Plugin.define({
  id: "profile",
  async setup(ctx) {
    const ops = createProfileOps({ configDir: CONFIG_DIR })
    let registration
    async function emitChanged(reason) {
      if (!registration || !registration.events || typeof registration.events.emit !== "function") return
      try {
        await registration.events.emit("changed", { reason })
      } catch (err) {
        console.error("[profile] event emit failed:", err)
      }
    }

    registration = await ctx.rpc.register(ProfileRpc, {
      list: async () => ops.listProfiles(ctx),
      select: async (input, context) => {
        const result = await ops.select(input ? input.name : undefined, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      preview: async (input, context) => ops.preview(input || {}, ctx, context),
      revert: async (input, context) => {
        const result = await ops.revert(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("backup")
        return result
      },
      "backups.list": async () => ops.listBackups(),
      "agents.list": async () => ops.listAgents(),
      "providers.list": async () => ops.listProviders(ctx),
      apply: async (input, context) => {
        const result = await ops.apply(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("agents.name")
        return result
      },
      "profiles.save": async (input, context) => {
        const result = await ops.save(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      "profiles.delete": async (input, context) => {
        const result = await ops.delete(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      "profiles.duplicate": async (input, context) => {
        const result = await ops.duplicate(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      "profiles.rename": async (input, context) => {
        const result = await ops.rename(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      "profiles.export": async (input, context) => ops.export(input || {}, ctx, context),
      "profiles.import": async (input, context) => {
        const result = await ops.import(input || {}, ctx, context)
        if (result && result.ok === true) await emitChanged("profile")
        return result
      },
      "ui.get": async () => ({
        indicator: await ops.readUiIndicator(ctx),
        favorites: await ops.readUiFavorites(ctx),
      }),
      "ui.set": async (input, context) => {
        const result = await ops.uiSet(input || {}, ctx, context)
        if (result && typeof result.indicator === "string" && Array.isArray(result.favorites)) {
          await emitChanged("ui")
        }
        return result
      },
    })
  },
})
