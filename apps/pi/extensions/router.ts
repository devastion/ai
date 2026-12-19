import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRouteRequest,
} from "@earendil-works/pi-coding-agent";

import { routerTargets } from "../config/models.ts";
import { completeArgs } from "../lib/completions.ts";
import { toast } from "../lib/ui/toast.ts";

type Provider = keyof typeof routerTargets;
const providers = Object.keys(routerTargets);

function isProvider(value: string): value is Provider {
  return providers.includes(value);
}

function loadProvider(path: string): Provider {
  try {
    const saved = readFileSync(path, "utf8").trim();
    if (isProvider(saved)) {
      return saved;
    }
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw error;
    }
  }
  return "openai";
}

const REVIEW_PHASE = "router-review-phase";

function reviewPhase(ctx: ExtensionContext): "plan" | "implement" {
  const phase = ctx.sessionManager
    .getBranch()
    .findLast(
      (entry) =>
        entry.type === "custom" &&
        entry.customType === REVIEW_PHASE &&
        (entry.data === "plan" || entry.data === "implement"),
    );
  return phase?.type === "custom" && phase.data === "implement"
    ? "implement"
    : "plan";
}

function editedThisTurn(messages: ModelRouteRequest["messages"]): boolean {
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  return messages
    .slice(lastUser + 1)
    .some(
      (message) =>
        message.role === "toolResult" &&
        !message.isError &&
        (message.toolName === "edit" || message.toolName === "write"),
    );
}

export default function router(pi: ExtensionAPI): void {
  const path = join(getAgentDir(), "router-provider");
  let provider = loadProvider(path);

  pi.registerCommand("router", {
    description: "Choose the global router provider: [openai|anthropic]",
    getArgumentCompletions: completeArgs(providers),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        throw new Error("/router requires interactive TUI or RPC mode.");
      }
      const requested =
        args.trim() ||
        (await ctx.ui.select(
          `Router provider (current: ${provider})`,
          providers,
        ));
      if (requested === undefined) {
        return;
      }
      if (!isProvider(requested)) {
        toast(ctx, "Usage: /router [openai|anthropic]", "warning");
        return;
      }
      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        toast(ctx, "Wait for the agent to settle first.", "warning");
        return;
      }

      const temporary = `${path}.${process.pid}.tmp`;
      try {
        writeFileSync(temporary, `${requested}\n`, { mode: 0o600 });
        renameSync(temporary, path);
      } catch {
        toast(ctx, "Could not save the router provider.", "error");
        return;
      }
      provider = requested;
      toast(ctx, `Router provider: ${provider}.`, "info");
    },
  });

  for (const id of ["auto", "review"] as const) {
    const planning = id === "review" ? "reviewPlanning" : "autoPlanning";
    pi.registerVirtualModel<"implementation">({
      provider: "router",
      id,
      name: id === "auto" ? "Auto (Plan → Implement)" : "Reviewed Handoff",
      thinkingLevels: [
        "off",
        "minimal",
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ],
      route({ reason, failed, messages, state, thinkingLevel }, ctx) {
        if (reason === "retry" && failed) {
          return {
            model: failed.model,
            thinkingLevel: failed.thinkingLevel ?? thinkingLevel,
          };
        }

        const handoff =
          id === "auto" &&
          reason === "continuation" &&
          state !== "implementation" &&
          editedThisTurn(messages);
        const implementing =
          reason === "direct" ||
          (id === "review"
            ? reviewPhase(ctx) === "implement"
            : state === "implementation" || handoff);
        const target =
          routerTargets[provider][implementing ? "implementation" : planning];
        const model = ctx.modelRegistry.find(provider, target);
        if (!model) {
          throw new Error(
            `router/${id}: ${provider}/${target} is not in Pi's model catalog`,
          );
        }

        return handoff
          ? { model, thinkingLevel, state: "implementation" }
          : { model, thinkingLevel };
      },
    });
  }

  pi.registerCommand("prewalk", {
    description: "Show or change the router/review phase: [plan|implement]",
    getArgumentCompletions: completeArgs(["plan", "implement"]),
    handler(args, ctx) {
      if (ctx.mode !== "tui" && ctx.mode !== "rpc") {
        return Promise.reject(
          new Error("/prewalk requires interactive TUI or RPC mode."),
        );
      }
      if (ctx.model?.provider !== "router" || ctx.model.id !== "review") {
        toast(ctx, "Select router/review before using /prewalk.", "warning");
        return Promise.resolve();
      }
      const requested = args.trim();
      if (requested && requested !== "plan" && requested !== "implement") {
        toast(ctx, "Usage: /prewalk [plan|implement]", "warning");
        return Promise.resolve();
      }
      if (requested && (!ctx.isIdle() || ctx.hasPendingMessages())) {
        toast(ctx, "Wait for the agent to settle first.", "warning");
        return Promise.resolve();
      }

      const current = reviewPhase(ctx);
      if (requested && requested !== current) {
        pi.appendEntry(REVIEW_PHASE, requested);
      }
      const implementing = (requested || current) === "implement";
      const phase = implementing ? "Implementation" : "Planning";
      const target =
        routerTargets[provider][
          implementing ? "implementation" : "reviewPlanning"
        ];
      toast(ctx, `${phase}: next turn uses ${provider}/${target}.`, "info");
      return Promise.resolve();
    },
  });
}
