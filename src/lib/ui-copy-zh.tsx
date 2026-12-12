import { Fragment, type ReactNode } from "react";

import { activeLocale } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";

export interface UiCopyOptions {
  /** Override used when an instruction refers to the generic "完成" button next to a card's actual primary done label. */
  doneLabel?: string;
}

const CJK_CHAR = /[\u4e00-\u9fff]/;

// Skip fenced blocks (including an open fence while streaming), inline code, markdown link URLs, and bare URLs.
const PROTECTED_SEGMENT = /(?:```|~~~)[\s\S]*?(?:(?:```|~~~)|$)|`[^`\n]+`|\]\([^)\n]+\)|https?:\/\/[^\s<>"')\]]+/g;

const KIND_ZH: Readonly<Record<string, string>> = {
  panel: "面板",
  tab: "标签页",
  tabs: "标签页",
  panels: "面板",
};

const mapKind = (raw: string): string => KIND_ZH[raw.toLowerCase()] ?? raw;

const SPECIFIC_BUTTONS = "我已完成|接管控制|接管操作|使用我浏览器中的登录状态|保存并继续|保存登录信息|添加备注";
const SHORT_BUTTONS = "跳过|取消|重试|继续|打开|关闭|完成|接管";
const CLICK_PREFIX = /(点击(?:下方|右下角|左下角|卡片中)?的?|点按|轻点|按下|按一下|(?<![a-zA-Z0-9\u4e00-\u9fff])点(?![击赞评头])|(?<![a-zA-Z0-9\u4e00-\u9fff])按(?![照钮时下]))(\s*)/;

const SPECIFIC_BUTTON_RE = new RegExp(`${CLICK_PREFIX.source}(?!「)(${SPECIFIC_BUTTONS})(?!」)`, "g");
const SHORT_BUTTON_RE = new RegExp(
  `${CLICK_PREFIX.source}(?!「)(${SHORT_BUTTONS})(?!」)(?=$|[，。、；：！？）)\\]\\s"”]|按钮|键|即可|后(?![面续])|以继续)`,
  "g",
);

function rewriteZhProse(segment: string, doneLabel: string): string {
  let out = segment;

  // Already-bracketed English UI mentions inside Chinese text.
  out = out
    .replace(/「\s*Screen\s*(panel|面板|界面)?\s*」/gi, (_m, kind?: string) => (kind ? `「屏幕」${mapKind(kind)}` : "「屏幕」"))
    .replace(/「\s*Browser\s*(tabs?|panels?|标签页?|页签|面板)?\s*」/gi, (_m, kind?: string) => (kind ? `「浏览器」${mapKind(kind)}` : "「浏览器」"))
    .replace(/「\s*Computer\s*(tabs?|panels?|标签页?|页签|面板)?\s*」/gi, (_m, kind?: string) => (kind ? `「电脑」${mapKind(kind)}` : "「电脑」"))
    .replace(/「\s*Take\s+over\s*」/gi, "「接管」")
    .replace(/「\s*Take\s+control\s*」/gi, "「接管控制」")
    .replace(/「\s*I['’]m\s+done\s*」/gi, `「${doneLabel}」`)
    .replace(/「\s*Add\s+a\s+note\s*」/gi, "「添加备注」")
    .replace(/「\s*Skip\s*」/gi, "「跳过」");

  // Mixed English panel/tab references (e.g. "Screen 面板的 Browser 标签页").
  out = out
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Screen\s+(panel|面板|界面)(?!」)/gi, (_m, kind: string) => `「屏幕」${mapKind(kind)}`)
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Browser\s+(tabs?|panels?|标签页?|页签|面板)(?!」)/gi, (_m, kind: string) => `「浏览器」${mapKind(kind)}`)
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Computer\s+(tabs?|panels?|标签页?|页签|面板)(?!」)/gi, (_m, kind: string) => `「电脑」${mapKind(kind)}`)
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Files\s+(tabs?|panels?|标签页?|页签|面板)(?!」)/gi, (_m, kind: string) => `「文件」${mapKind(kind)}`)
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Data\s+(tabs?|panels?|标签页?|页签|面板)(?!」)/gi, (_m, kind: string) => `「数据」${mapKind(kind)}`)
    .replace(/(?<![A-Za-z0-9_「-])(?:the\s+)?Routines\s+(tabs?|panels?|标签页?|页签|面板)(?!」)/gi, (_m, kind: string) => `「例行任务」${mapKind(kind)}`);

  // Standalone English button names inside CJK prose.
  if (CJK_CHAR.test(out)) {
    out = out
      .replace(/(?<![A-Za-z0-9_「-])Take\s+over(?![A-Za-z0-9_」-])/g, "「接管」")
      .replace(/(?<![A-Za-z0-9_「-])Take\s+control(?![A-Za-z0-9_」-])/g, "「接管控制」")
      .replace(/(?<![A-Za-z0-9_「-])I['’]m\s+done(?![A-Za-z0-9_」-])/g, `「${doneLabel}」`)
      .replace(/(?<![A-Za-z0-9_「-])Add\s+a\s+note(?![A-Za-z0-9_」-])/g, "「添加备注」")
      .replace(/(?<=[\u4e00-\u9fff\s“"（(/、或及与]|^)Skip(?=[\u4e00-\u9fff\s”"）)，。、；：!！？?]|$)/g, "「跳过」");
  }

  // Unbracketed Chinese UI panel/tab names and clickable action buttons.
  out = out
    .replace(/(?<!「)(屏幕)(?=\s*(?:面板|界面)(?!」))/g, "「$1」")
    .replace(/(?<!「)(浏览器|电脑|例行任务)(?=\s*(?:标签页?|页签|面板)(?!」))/g, "「$1」")
    .replace(SPECIFIC_BUTTON_RE, (_m, verb: string, _space: string, button: string) => `${verb}「${button}」`)
    .replace(SHORT_BUTTON_RE, (_m, verb: string, _space: string, button: string) => `${verb}「${button === "完成" ? doneLabel : button}」`);

  // Strip awkward ASCII spaces right around corner brackets in CJK sentences.
  out = out
    .replace(/([\u4e00-\u9fff，。、；：！？（【])\s+(?=「)/g, "$1")
    .replace(/(?<=」)\s+([\u4e00-\u9fff，。、；：！？）】])/g, "$1");

  return out;
}

/** Localizes mixed English panel/tab/button names in agent-written copy under Chinese locale and brackets UI labels with 「...」. */
export function localizeZhUiMentions(text: string, options?: UiCopyOptions): string {
  if (!text || !activeLocale().startsWith("zh")) return text;
  const doneLabel = options?.doneLabel ?? "完成";
  const hidden: string[] = [];
  const masked = text.replace(PROTECTED_SEGMENT, (match) => {
    const token = `\u0000UI_KEEP_${hidden.length}\u0000`;
    hidden.push(match);
    return token;
  });
  const rewritten = rewriteZhProse(masked, doneLabel);
  if (hidden.length === 0) return rewritten;
  // oxlint-disable-next-line no-control-regex -- restore sentinel spans skipped during UI copy normalization
  return rewritten.replace(/\u0000UI_KEEP_(\d+)\u0000/g, (_m, idx: string) => hidden[Number(idx)] ?? "");
}

const BRACKET_TOKEN = /(「[^」\n]+」)/g;

/** Renders plain-text instructions with localized UI references and medium ink emphasis on bracketed buttons/tabs. */
export function UiCopyText({ text, doneLabel }: { text: string; doneLabel?: string }): ReactNode {
  const locale = useActiveLocale();
  if (!locale.startsWith("zh")) return text;
  const normalized = localizeZhUiMentions(text, { doneLabel });
  const segments = normalized.split(BRACKET_TOKEN);
  if (segments.length <= 1) return normalized;
  return segments.map((segment, index) => (
    index % 2 === 1
      ? <span key={index} className="font-medium text-ink">{segment}</span>
      : <Fragment key={index}>{segment}</Fragment>
  ));
}
