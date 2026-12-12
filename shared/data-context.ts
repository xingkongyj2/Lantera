// The Data result a message is about. It travels as its own field
// (`dataContext` on POST /api/bots/:id/messages and on the stored message),
// never inside the message text: the text stays exactly what the person
// typed for every client, search and memory, and the server prepends the
// hint for the model when it composes the turn (promptWithDataContext).
import { SAVE_RUN_AS_SKILL_LINE } from "./learn-request.ts";

export interface DataContext {
  cardId: string;
}

/** The client's record of the result the Data tab is showing. */
export interface DataViewContext extends DataContext {
  botId: string;
  threadId: string;
}

export const DATA_CONTEXT_HINT = "The person is viewing this Data result. For a requested change, read the latest query with data_describe({id:cardId}), then update it in place with data_show({id:cardId,sql:...}). This context alone is not a request to change anything.";

/** The context to send with `text` to `recipient`, or undefined: never for
 * an empty send, a room, another bot or thread, or an opening command
 * (`/setup`, the save-run-as-skill line), which the server parses before
 * the model receives the turn. */
export function dataContextFor(text: string, view: DataViewContext | null | undefined, recipient?: { botId: string; threadId: string }): DataContext | undefined {
  if (!text || !view || !recipient || view.botId !== recipient.botId || view.threadId !== recipient.threadId) return undefined;
  const opening = text.trimStart();
  if (opening.startsWith("/") || opening.startsWith(SAVE_RUN_AS_SKILL_LINE)) return undefined;
  return { cardId: view.cardId };
}

/** What the model reads about the viewed result: the hint and the context
 * as one JSON envelope. `<` is escaped so the payload can never close it. */
export function dataContextPrompt(context: DataContext): string {
  const payload = JSON.stringify({ cardId: context.cardId, hint: DATA_CONTEXT_HINT }).replaceAll("<", "\\u003c");
  return `<data-context>${payload}</data-context>`;
}

/** The provider text for a user turn sent with context: the envelope first,
 * so even an unfinished code fence in the person's words cannot swallow it. */
export function promptWithDataContext(text: string, context: DataContext | undefined): string {
  return context ? `${dataContextPrompt(context)}\n\n${text}` : text;
}
