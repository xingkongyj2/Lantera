export const READ_APPS = ["gmail", "outlook", "googlecalendar"] as const;
export type ReadApp = (typeof READ_APPS)[number];
export type MailApp = "gmail" | "outlook";

export interface CalendarEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  transparent?: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  selfDeclined: boolean;
  attendees: Array<{ email: string; name?: string; self: boolean; organizer: boolean; response?: string }>;
  seriesId?: string;
  joinUrl?: string;
  location?: string;
  description?: string;
  calendarId?: string;
  ownedCalendar?: boolean;
  iCalUID?: string;
  originalStart?: number;
  organizer?: string;
}

export interface EmailHeader {
  id: string;
  threadId: string;
  at: number;
  from: string;
  subject: string;
  preview: string;
  app?: MailApp;
  link?: string;
}

export interface ThreadMessage {
  id: string;
  at: number;
  from: string;
}

const SIGNED_OUT = /\b(?:unauthori[sz]ed|unauthenticated|invalid[_ ]grant|expired|re-?connect|not connected|no connected account|not active|initiated|initializing|permission denied|forbidden|401|403)\b/i;

export class SourceError extends Error {
  readonly app: ReadApp;
  readonly signedOut: boolean;
  readonly severalAccounts: boolean;
  constructor(app: ReadApp, message: string, severalAccounts = false) {
    super(message);
    this.app = app;
    this.signedOut = SIGNED_OUT.test(message);
    this.severalAccounts = severalAccounts;
    this.name = "SourceError";
  }
}

export interface ReadSession {
  events(fromMs: number, toMs: number): Promise<CalendarEvent[]>;
  emails(sinceMs: number, limit: number): Promise<{ emails: EmailHeader[]; more: boolean }>;
  message(messageId: string): Promise<EmailHeader | null>;
  thread(threadId: string): Promise<ThreadMessage[]>;
  address(): Promise<string>;
  outlookEmails?(sinceMs: number, limit: number): Promise<EmailHeader[]>;
  outlookMessage?(messageId: string): Promise<EmailHeader | null>;
}

export interface ConnectedReads {
  connected(): Promise<Partial<Record<ReadApp, boolean>> | null>;
  session(botId?: string): ReadSession;
}
