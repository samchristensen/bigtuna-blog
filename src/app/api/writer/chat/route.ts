import { convertToModelMessages, createIdGenerator, isStepCount, streamText, tool, type UIMessage } from "ai";
import { z } from "zod";
import { queryParam } from "@/lib/agents";
import { getBrainstorm, renameIdea, saveMessages, saveOutline } from "@/lib/brainstorms";
import { checkEdits, editInputSchema, MAX_EDITS, type ProposedEdit } from "@/lib/edits";
import { toMarkdown } from "@/lib/editor/markdown";
import type { JSONContent } from "@/lib/editor/schema";
import { appMetrics } from "@/lib/metrics";
import { outlineMarkdown, outlineSchema, withIds, type Outline } from "@/lib/outline";
import { PERSONA_IDS, PERSONAS } from "@/lib/personas";
import { findPosts } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";
import { languageModel } from "@/lib/writer-models";

/** Messages the model sees: the newest ones (the outline carries what came before). */
const HISTORY = 40;
/** Draft text the model sees, in characters. */
const MAX_DRAFT = 40_000;

const bodySchema = z.object({
  id: z.uuid(),
  messageId: z.string().min(1).max(100),
  text: z.string().trim().min(1).max(8000),
  persona: z.enum(PERSONA_IDS as [string, ...string[]]),
  model: z.string().max(200).optional(),
  /** The reply will be read aloud: keep it short and spoken. */
  voice: z.boolean().optional(),
  /** The post as it is on screen (unsaved edits included). */
  draft: z
    .object({
      title: z.string().max(200),
      description: z.string().max(400),
      content: z.custom<JSONContent>((v) => typeof v === "object" && v !== null && (v as JSONContent).type === "doc"),
    })
    .optional(),
  /** The outline as it stands in the draft (the draft holds it); absent for ideas. Lenient: the owner wrote some of it. */
  outline: z
    .array(z.object({ id: z.string().max(40).optional(), heading: z.string().max(500), points: z.array(z.string().max(2000)).max(50) }))
    .max(60)
    .optional(),
});

type Body = z.infer<typeof bodySchema>;

const NO_STORE = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: NO_STORE });

/**
 * The writing assistant (owner only). Takes the owner's newest message, answers as the chosen persona
 * with the conversation, outline and draft as context, and streams the reply (AI SDK UI message stream).
 * The conversation and outline are saved with the brainstorm.
 */
export async function POST(req: Request) {
  const viewer = await getViewer();
  if (!viewer?.isOwner) return fail(401, "Sign in again.");
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Invalid request.");
  const body = parsed.data;

  const brainstorm = await getBrainstorm(body.id);
  if (!brainstorm) return fail(404, "That conversation no longer exists.");
  const model = languageModel(body.model, brainstorm.id);
  if (!model) return fail(503, "No model is configured. Set ASSISTANT_URL (and ASSISTANT_KEY, ASSISTANT_MODELS) on the server.");

  const userMessage: UIMessage = { id: body.messageId, role: "user", parts: [{ type: "text", text: body.text }] };
  const messages = [...brainstorm.messages.filter((m) => m.id !== userMessage.id), userMessage];
  // Kept even when the model call fails, so the owner's words are never lost.
  await saveMessages(brainstorm.id, messages);

  const tools = {
    update_outline: tool({
      description: body.outline
        ? "Rewrite the outline that lives in the draft (headings with outline notes under them). Send the whole outline every time, in order. Keep each existing section's id so it is edited where it is, with the writer's text under it; leave the id out for a new section. A section you leave out loses its outline note (the writer's text under it stays)."
        : "Replace the idea's outline, shown beside this chat. Send the whole outline every time, in order. Keep each existing section's id; leave the id out for a new section. Sections you leave out are removed.",
      inputSchema: z.object({ sections: outlineSchema }),
      execute: async ({ sections }) => {
        const outline = withIds(sections);
        await saveOutline(brainstorm.id, outline);
        return { saved: true, outline };
      },
    }),
    search_my_posts: tool({
      description: "Full-text search of the writer's published posts, to connect this piece to what they wrote before.",
      inputSchema: z.object({ query: queryParam }),
      execute: async ({ query }) =>
        (await findPosts(viewer, { query, limit: 5 })).map((p) => ({
          title: p.title,
          description: p.description,
          url: `/writing/${p.slug}`,
          published: p.publishedAt.toISOString().slice(0, 10),
          snippet: p.snippet ?? null,
        })),
    }),
    ...(brainstorm.postId !== null &&
      body.draft && {
        propose_edits: tool({
          description:
            "Propose small edits to the writer's text. For each edit, quote the text to change exactly as it reads (plain text, no Markdown syntax like ** or # or links) inside one paragraph or heading, with enough words around the change that it matches once in the post, and give what it becomes. Keep each edit small: a word, a phrase or a sentence. Repeat the unchanged words exactly. The writer reviews every edit in their draft and accepts or rejects it. Edits that cannot be matched come back as problems: fix them and call this tool again with only the corrected edits.",
          inputSchema: z.object({ edits: z.array(editInputSchema).min(1).max(MAX_EDITS) }),
          execute: async ({ edits }) => {
            const { ok, problems } = checkEdits(body.draft!.content, edits);
            const proposed: ProposedEdit[] = ok.map((e) => ({ ...e, id: "e" + crypto.randomUUID().replaceAll("-", "").slice(0, 10) }));
            return { proposed, problems };
          },
        }),
      }),
    ...(brainstorm.postId === null && {
      name_idea: tool({
        description: "Give this idea a short working name (shown in the writer's list of ideas). Use it once the topic is clear, or when the writer asks.",
        inputSchema: z.object({ title: z.string().trim().min(1).max(120) }),
        execute: async ({ title }) => {
          await renameIdea(brainstorm.id, title);
          return { saved: true };
        },
      }),
    }),
  };

  const result = streamText({
    model,
    instructions: instructions(body, brainstorm.title, body.outline ?? brainstorm.outline),
    messages: await convertToModelMessages(messages.slice(-HISTORY), { tools }),
    tools,
    stopWhen: isStepCount(5),
    onEnd: ({ model: used, usage }) => {
      const m = appMetrics();
      m.writerTurns.add(1, { persona: body.persona });
      if (usage.inputTokens) m.writerTokens.add(usage.inputTokens, { model: used.modelId, type: "input" });
      if (usage.outputTokens) m.writerTokens.add(usage.outputTokens, { model: used.modelId, type: "output" });
    },
  });

  return result.toUIMessageStreamResponse({
    headers: NO_STORE,
    originalMessages: messages,
    generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
    onEnd: async ({ messages: all }) => {
      await saveMessages(brainstorm.id, all);
    },
    onError: (error) => {
      console.error("writer chat", error);
      return error instanceof Error ? `The model call failed: ${error.message}` : "The model call failed.";
    },
  });
}

function instructions(body: Body, ideaTitle: string, outline: Outline): string {
  const persona = PERSONAS[body.persona as keyof typeof PERSONAS];
  const draft = body.draft;
  const draftText = draft ? toMarkdown(draft.content, siteOrigin()).slice(0, MAX_DRAFT) : "";
  return [
    `You are a writing partner inside the admin of bigtuna.dev, a personal blog. You talk with its author while they plan and write an article.`,
    persona.prompt,
    `Ground rules:
- You help the writer think, and you do not write the article for them: no new paragraphs or sections.
- When the writer asks for edits (cleanup, typos, grammar, clarity), or you are the copy editor, propose them with propose_edits (only available with a draft). Make the smallest change that fixes each problem, keeping their words, voice, claims and stream of thought; never add ideas, and never rewrite whole paragraphs unless asked. After proposing, say in one or two short lines what kind of changes you proposed; do not list every edit, the writer sees them in the draft. If there is no draft, say that editing needs a draft.
- ${
      body.outline
        ? "The outline lives in the draft itself: each section is a heading with an outline note (the points to cover) under it, and the writer writes their text under those. Change it only with update_outline, which edits the draft in place."
        : "The outline is the shared whiteboard beside this chat. Change it only with update_outline."
    } Send the whole outline, keeping section ids. After changing it, say in one short line what changed; do not repeat the outline in your reply.
- Use search_my_posts when an earlier post of theirs might be relevant, and name it by title.
- Be brief and conversational: at most a few short paragraphs. Plain Markdown is fine.`,
    body.voice
      ? `This conversation is spoken aloud. Reply in one to three short spoken sentences: no Markdown, no lists, no headings, no URLs. Put structure in the outline, not in your reply.`
      : "",
    `Current outline:\n${outline.length ? outlineMarkdown(outline) : "(empty)"}`,
    draft
      ? `The draft as it is on screen now (outline notes in it are not shown; it is shown as Markdown, but propose_edits must quote the text as it reads, without the Markdown syntax):\nTitle: ${draft.title || "(untitled)"}\nDescription: ${draft.description || "(none)"}\n\n${draftText || "(no text yet)"}`
      : `This is a free-standing idea, not a draft yet${ideaTitle ? `, named "${ideaTitle}"` : " and not named yet"}.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
