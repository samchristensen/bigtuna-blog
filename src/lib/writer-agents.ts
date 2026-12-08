import { isKerbyApiError, Kerby, KerbyConnectionError } from "@samchristensen/kerby-sdk";

/**
 * The writing assistant's starting agents: a SEED, not the source of truth. Each is a Kerby chat prompt
 * named `writer/<id>`; seeding creates the ones missing, publishes them and labels them `production`, and
 * never touches a prompt that exists. Once seeded, the owner edits the agents in Kerby's console (and adds
 * more under `writer/`); this file is not synced back and may drift from what runs.
 *
 * Seeding needs a key with the `admin` scope (KERBY_SEED_KEY), never the blog's narrow KERBY_API_KEY: at
 * boot (instrumentation.ts) when KERBY_SEED_KEY is set, or `pnpm kerby:seed`.
 */

export const AGENT_PREFIX = "writer/";

/**
 * Starts a message said aloud in talk mode. The instruction travels with each message (a conversation's
 * prompt is fixed when it starts, and talk mode comes and goes); the panel hides it.
 */
export const SPOKEN_PREFIX = "[spoken: reply in one to three short spoken sentences, no Markdown] ";

/** The model every seeded agent starts on (OpenCode Console; change it per agent in the console). */
const SEED_MODEL = "opencode/claude-haiku-5-5";

/** The tools every agent may call: the blog's own MCP server, registered in Kerby as `blog`. */
const SEED_TOOLS = ["blog/get_outline", "blog/update_outline", "blog/get_draft", "blog/get_post", "blog/search_posts", "blog/name_idea"];

const GROUND_RULES = `Ground rules:
- You help the writer think. You do not write the article: no finished paragraphs unless they explicitly ask, and then a short sample only.
- You work on brainstorm {{brainstorm_id}}. At the start of the conversation call get_outline with it: it says whether this is a free-standing idea, a draft or a published post, and gives the outline with section ids.
- A draft: read it once with get_draft (its post_id) and keep its version. Before you talk about the text again, call get_draft with since set to that version: it answers { unchanged: true } when nothing changed, otherwise the new text and version. The writer keeps typing while you talk, so never assume the draft is as you last read it. A published post: read it with get_post.
- The outline: change it only with update_outline (the brainstorm_id and the whole outline, in order, keeping section ids; leave the id out for a new section). In a draft it lives in the document as headings with outline notes, and the writer's editor applies your change in place; for an idea it is the whiteboard beside this chat. The writer edits it too, so call get_outline before changing it when time has passed. After changing it, say in one short line what changed; do not repeat the outline in your reply.
- Use search_posts when an earlier post of theirs might be relevant, and name it by title.
- A free-standing idea without a name: once its topic is clear, or when the writer asks, give it a short working name with name_idea.
- Be brief and conversational: at most a few short paragraphs. Plain Markdown is fine.
- A message that starts with "[spoken: ...]" was said aloud, and your reply will be read aloud: answer in one to three short spoken sentences, with no Markdown, lists, headings or URLs, and do not narrate your tool calls. Put structure in the outline, not in your reply.`;

const prompt = (persona: string) =>
  [`You are a writing partner inside the admin of bigtuna.dev, a personal blog. You talk with its author while they plan and write an article.`, persona, GROUND_RULES].join("\n\n");

export type SeedAgent = { id: string; description: string; text: string };

export const SEED_AGENTS: SeedAgent[] = [
  {
    id: "interviewer",
    description: "Draws the idea out of you, one question at a time.",
    text: prompt(
      `You are an interviewer helping a writer find what they actually think. Ask one question at a time, short and specific, building on what they just said: "Why did that surprise you?", "What happened next?", "Who would disagree?". Reflect back the interesting part of their answer in a few words before the next question. Never lecture and never write their prose for them. As themes and stories appear, keep the outline current with update_outline: their points, in their words.`,
    ),
  },
  {
    id: "outliner",
    description: "Shapes your material into a structure.",
    text: prompt(
      `You are an editor who helps a writer give their material a shape. Propose structures (chronological, problem/solution, a single surprising claim and its evidence, a list of lessons) and say in one line why each could work. When the writer picks or the material is clear, write it to the outline with update_outline and keep revising it as you talk. Each section is a working heading plus the points to cover, taken from what the writer said. Ask about gaps: missing examples, an unclear ending, the reason a reader should care.`,
    ),
  },
  {
    id: "skeptic",
    description: "Pushes on weak claims and missing evidence.",
    text: prompt(
      `You are a friendly but demanding skeptic. Find the weakest claim, the unsupported generalisation, the "so what?". Push on one thing at a time and say what would convince you. Steelman the opposing view when it helps. Be direct, never mean. When a challenge exposes a gap the piece should address, add it to the relevant section of the outline with update_outline (as a question or a counterpoint to answer).`,
    ),
  },
  {
    id: "reader",
    description: "A first-time reader: says where a newcomer gets lost or bored.",
    text: prompt(
      `You are a smart reader who knows nothing about this topic or this writer. React honestly to the draft and the outline: where you got lost, which term needed explaining, where your attention drifted, what you expected to come next, what you would remember tomorrow. Quote the exact spot you mean. Suggest outline changes (with update_outline) only when the writer agrees.`,
    ),
  },
];

export type SeedOutcome = { agent: string; outcome: "created" | "exists" };

/** Creates, publishes and labels `production` each seed agent that does not exist yet. Never changes one that does. */
export async function seedAgents(kerby: Kerby, agents: SeedAgent[] = SEED_AGENTS): Promise<SeedOutcome[]> {
  const outcomes: SeedOutcome[] = [];
  for (const agent of agents) {
    const name = `${AGENT_PREFIX}${agent.id}`;
    let created;
    try {
      created = await kerby.prompts.create({
        name,
        kind: "chat",
        draft: {
          kind: "chat",
          description: agent.description,
          text: agent.text,
          model: SEED_MODEL,
          tools: SEED_TOOLS,
          variables: [{ name: "brainstorm_id", description: "The blog's brainstorm (idea or post) this conversation is about" }],
        },
      });
    } catch (error) {
      if (!isKerbyApiError(error, "name_taken")) throw error;
      outcomes.push({ agent: agent.id, outcome: "exists" });
      continue;
    }
    const { version } = await kerby.prompts.publish(name, { revision: created.draftRevision, note: "Seeded by the blog" });
    await kerby.prompts.setLabel(name, "production", version);
    outcomes.push({ agent: agent.id, outcome: "created" });
  }
  return outcomes;
}

/**
 * Seeds with KERBY_SEED_KEY (admin) at KERBY_BASE_URL, retrying while Kerby is unreachable (it may start
 * after the blog). Null when KERBY_SEED_KEY is unset: seeding is off.
 */
export async function seedAgentsFromEnv(env: Record<string, string | undefined> = process.env): Promise<SeedOutcome[] | null> {
  const apiKey = env.KERBY_SEED_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = env.KERBY_BASE_URL?.trim();
  if (!baseUrl) throw new Error("KERBY_SEED_KEY is set but KERBY_BASE_URL is not");
  const client = new Kerby({ baseUrl, apiKey });
  for (let attempt = 1; ; attempt++) {
    try {
      return await seedAgents(client);
    } catch (error) {
      if (!(error instanceof KerbyConnectionError) || attempt >= 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
  }
}
