// Settings → Features → Skill Burger, as the server sees it: off unless config.json says true, and off it takes the run
// and edit tools out of every conversation's list.
import { describe, expect, it } from "vitest";

import { agentsServerEnv, type AgentsConversation } from "../agents-turn.ts";
import { parseConfigPatch } from "../config.ts";
import { availableTools, catalogProfileFromEnv } from "../drivers/agents-catalog.ts";
import { WORKFLOW_TOOL_NAMES } from "../drivers/agents-workflow-tool.ts";
import { skillBurgerEnabled } from "./store.ts";

const HOST: AgentsConversation["host"] = { skillAuthoring: true, sharedComputers: false, cloudHome: false, team: false, voiceNotes: false, x: false, research: false, imageGeneration: false, localVm: true };
const CHAT: AgentsConversation = { threadId: "thread-1", bot: { id: "bot-1" }, room: false, teamComputer: false, host: HOST };
const listedFor = (host: AgentsConversation["host"]) =>
  availableTools(catalogProfileFromEnv(agentsServerEnv({ ...CHAT, host }, { generation: "g", depth: 0, skillAuthoring: true }, () => "bearer", "http://127.0.0.1:1")))
    .map((tool) => tool.name);

describe("the Skill Burger switch on the server", () => {
  it("is off unless config.json says true", () => {
    expect(skillBurgerEnabled({})).toBe(false);
    expect(skillBurgerEnabled({ features: {} })).toBe(false);
    expect(skillBurgerEnabled({ features: { skillBurger: true } })).toBe(true);
    expect(skillBurgerEnabled({ features: { skillBurger: false } })).toBe(false);
  });

  it("is a config.json field Settings can patch, with thread tabs beside it", () => {
    const patch = parseConfigPatch({ features: { skillBurger: true, threadTabs: true, roomFeed: false } });
    expect(patch).toMatchObject({ features: { skillBurger: true, threadTabs: true } });
    // The room feed's retired switch, from an older client, is dropped rather than refused.
    expect(patch.features).not.toHaveProperty("roomFeed");
  });

  it("offers the run and edit tools while on, and neither while off", () => {
    for (const name of WORKFLOW_TOOL_NAMES) {
      expect(listedFor(HOST)).not.toContain(name);
      expect(listedFor({ ...HOST, skillBurger: false })).not.toContain(name);
      expect(listedFor({ ...HOST, skillBurger: true })).toContain(name);
    }
    expect(listedFor({ ...HOST, skillBurger: false })).toEqual(listedFor({ ...HOST, skillBurger: true }).filter((name) => !WORKFLOW_TOOL_NAMES.has(name)));
  });

  it("keeps the tools for an agents server started without the switch", () => {
    const names = availableTools(catalogProfileFromEnv({})).map((tool) => tool.name);
    for (const name of WORKFLOW_TOOL_NAMES) expect(names).toContain(name);
  });
});
